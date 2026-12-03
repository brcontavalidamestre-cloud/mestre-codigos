"""Support requests for Loja Mestre.

A paid customer reports that the account they received has a problem. In that
single action the store:

1. revokes the individual code link already delivered for that order (the nonce
   rotates, so the ticket the customer holds stops validating on the central
   panel);
2. pulls a fresh login from the dedicated support stock;
3. hands the customer the new email, the new password and the new individual
   code link;
4. announces the old (broken) email, the new email and the support date on the
   Telegram bot.

Every request must carry the guest receipt token of the order, exactly like
``/api/loja/meus-pedidos``, so a stranger cannot trigger support for someone
else's purchase.
"""
import json
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone

from flask import Blueprint, abort, jsonify, request, session

from store_guest import (guest_order_allowed, public_delivery_fields,
                         access_expires_at, access_days_left, access_active,
                         ACCESS_DAYS, DAY_SECONDS)

STORE_HOST = 'lojamestre.onrender.com'
SUPPORT_FILE_NAME = 'stock_suporte.json'
MESSAGE_NO_STOCK = ('Não há login de suporte disponível no momento. '
                    'Fale com o vendedor para liberar um acesso novo.')
MESSAGE_NO_ORDER = ('Não encontramos uma compra sua com este email neste navegador. '
                    'Use o mesmo navegador da compra ou fale com o vendedor.')

WINDOW_SECONDS = 900
WINDOW_LIMIT = 10

# Direito de suporte: 30 dias contados da data do pagamento, a mesma âncora do
# prazo de uso (ACCESS_DAYS em store_guest). A âncora NUNCA é reiniciada — cada
# troca herda os dias que faltam do login anterior, então o cliente pode trocar
# quantas vezes precisar dentro do mês, mas sempre com o mesmo prazo final.
MESSAGE_OUT_OF_WINDOW = ('O prazo de %d dias do suporte desta compra já terminou. '
                         'Fale com o vendedor para renovar o acesso.') % ACCESS_DAYS
MESSAGE_OLD_EMAIL = ('Este email não é mais a conta atual do seu acesso — ele já foi '
                     'trocado. Informe o email que você recebeu na última troca.')

_lock = threading.RLock()
_recent = {}
_recent_lock = threading.Lock()


def store_host_enabled():
    return request.host.lower().split(':', 1)[0] == STORE_HOST


def _now():
    return int(time.time())


def _clean(value, limit=254):
    return str(value or '').strip()[:limit]


def _bit(text):
    return re.sub(r'\s+', ' ', str(text or '')).strip()


def support_file(data_dir):
    return os.path.join(data_dir, SUPPORT_FILE_NAME)


def load_support_stock(data_dir):
    path = support_file(data_dir)
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, 'r', encoding='utf-8') as handle:
            data = json.load(handle)
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


def save_support_stock(data_dir, stock):
    path = support_file(data_dir)
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as handle:
        json.dump(stock if isinstance(stock, dict) else {}, handle, ensure_ascii=False)
    os.replace(tmp, path)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def take_support_item(data_dir, product_id):
    """Claim the first unused item from the support stock of a product."""
    with _lock:
        stock = load_support_stock(data_dir)
        items = [i for i in (stock.get(product_id) or []) if isinstance(i, dict)]
        for item in items:
            if item.get('used'):
                continue
            item['used'] = True
            item['used_at'] = _now()
            stock[product_id] = items
            save_support_stock(data_dir, stock)
            return item
    return None


def _throttle(key):
    now = time.time()
    with _recent_lock:
        hits = [stamp for stamp in _recent.get(key, []) if now - stamp < WINDOW_SECONDS]
        if len(hits) >= WINDOW_LIMIT:
            _recent[key] = hits
            return False
        hits.append(now)
        _recent[key] = hits
    return True


def _brt(timestamp):
    return datetime.fromtimestamp(timestamp, timezone(timedelta(hours=-3))).strftime('%d/%m/%Y %H:%M:%S')


def format_support(order, previous_email, new_email, when):
    """Telegram text for a support event.

    Passwords, receipt tokens and code-access links never leave the store, the
    same rule already enforced for paid-sale notices.
    """
    def clean(value, limit=120):
        return _bit(value)[:limit] or 'Não informado'

    expires = access_expires_at(order)
    days_left = access_days_left(order, when)
    if expires and days_left is not None:
        prazo = '%s (restam %d dia%s)' % (_brt(expires), days_left, '' if days_left == 1 else 's')
    else:
        prazo = 'Não informado'
    return '\n'.join([
        '🛠️ NOVO SUPORTE — LOJA MESTRE',
        'Pedido: ' + clean(order.get('id')),
        'Produto: ' + clean(order.get('product_name')),
        'Email do cliente: ' + clean(order.get('customer_email')),
        'Conta antiga (com problema): ' + clean(previous_email),
        'Conta nova enviada: ' + clean(new_email),
        'Data do suporte: ' + _brt(when) + ' (Brasília)',
        'Prazo do acesso (não reinicia na troca): ' + prazo,
        'Histórico: https://lojamestre.onrender.com/admin/telegram-vendas',
    ])


def _default_notifier(text):
    from telegram_sales import send_message
    send_message(text)


def register_store_support(app, data_dir, load_orders, save_orders,
                           load_stock, save_stock, load_products=None,
                           next_stock_item=None, notifier=None):
    bp = Blueprint('store_support', __name__)
    notify = notifier or _default_notifier

    def host_guard():
        if not store_host_enabled():
            abort(404)

    def admin_only(fn):
        from functools import wraps

        @wraps(fn)
        def wrapped(*args, **kwargs):
            host_guard()
            if not session.get('logged_in'):
                return jsonify(success=False, message='Faça login no painel.', redirect='/login'), 401
            if session.get('role') != 'admin':
                return jsonify(success=False, message='Acesso restrito ao administrador.'), 403
            return fn(*args, **kwargs)
        return wrapped

    def candidates_for(orders, target, order_id):
        """Paid direct-link orders that handed out this email *and* belong to caller."""
        target = _clean(target).lower()
        found = []
        for order in orders:
            if not isinstance(order, dict):
                continue
            if order.get('status') != 'paid':
                continue
            if order.get('delivery_mode') != 'direct-link':
                continue
            if _clean(order.get('delivered_email')).lower() != target:
                continue
            if order_id and order.get('id') != order_id:
                continue
            if not guest_order_allowed(order):
                continue
            found.append(order)
        found.sort(key=lambda order: order.get('paid_at') or order.get('created_at') or 0, reverse=True)
        return found

    def _was_previous_email(order, target, order_id):
        """O cliente informou uma conta que já foi trocada por um suporte anterior?"""
        if not isinstance(order, dict):
            return False
        if order_id and order.get('id') != order_id:
            return False
        if order.get('status') != 'paid' or order.get('delivery_mode') != 'direct-link':
            return False
        history = order.get('support_requests')
        if not isinstance(history, list):
            return False
        # Só revela o histórico para quem comprovou ser o dono do pedido.
        if not guest_order_allowed(order):
            return False
        target = _clean(target).lower()
        return any(isinstance(e, dict) and _clean(e.get('previous_email')).lower() == target
                   for e in history)

    def in_window_accounts(orders, buyer_email):
        """Contas entregues ao comprador que ainda estão no prazo de troca.

        Só entra na lista o pedido cujo recibo o navegador comprovou
        (``guest_order_allowed``), então ninguém vê a conta de outra pessoa.
        """
        target = _clean(buyer_email).lower()
        rows = []
        for order in orders:
            if not isinstance(order, dict):
                continue
            if order.get('status') != 'paid':
                continue
            if order.get('delivery_mode') != 'direct-link':
                continue
            if _clean(order.get('customer_email')).lower() != target:
                continue
            if not order.get('delivered_email') or not order.get('delivered_password'):
                continue
            if not guest_order_allowed(order):
                continue
            if not access_active(order):
                continue
            expires = access_expires_at(order)
            history = order.get('support_requests')
            rows.append({
                'order_id': order.get('id'),
                'product_name': order.get('product_name'),
                'delivered_email': _clean(order.get('delivered_email')).lower(),
                'access_days_left': access_days_left(order),
                'access_expires_at': expires,
                'access_expires_label': _brt(expires) if expires else '',
                'pending': bool(order.get('support_pending')),
                'exchanges': len(history) if isinstance(history, list) else 0,
            })
        # Menos dias restantes primeiro: é quem precisa de atenção antes.
        rows.sort(key=lambda row: row.get('access_days_left') or 0)
        return rows

    @bp.post('/api/loja/suporte/contas')
    def list_support_accounts():
        """Etapa 1: o cliente informa o email da compra e recebe as contas no prazo."""
        host_guard()
        data = request.get_json(silent=True) or {}
        if not isinstance(data, dict):
            return jsonify(success=False, message='Dados inválidos.'), 400
        buyer_email = _clean(data.get('email') or data.get('buyer_email')).lower()
        if not buyer_email or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', buyer_email):
            return jsonify(success=False, message='Informe o email usado na compra.'), 400

        orders = load_orders()
        accounts = in_window_accounts(orders, buyer_email)
        if not accounts:
            # Distingue "não achei a compra" de "o prazo já acabou".
            expired = 0
            for order in orders:
                if not isinstance(order, dict):
                    continue
                if _clean(order.get('customer_email')).lower() != buyer_email:
                    continue
                if order.get('status') != 'paid' or order.get('delivery_mode') != 'direct-link':
                    continue
                if not guest_order_allowed(order):
                    continue
                if not access_active(order):
                    expired += 1
            return jsonify(success=True, accounts=[], expired=expired, window_days=ACCESS_DAYS,
                           message=(MESSAGE_OUT_OF_WINDOW if expired else MESSAGE_NO_ORDER))
        return jsonify(success=True, accounts=accounts, expired=0,
                       window_days=ACCESS_DAYS, message='')

    def mark_old_stock_item(product_id, order_id, when):
        stock = load_stock()
        changed = False
        for item in stock.get(product_id) or []:
            if not isinstance(item, dict) or item.get('order_id') != order_id:
                continue
            if item.get('support_revoked_at'):
                continue
            item['support_revoked_at'] = when
            item['support_revoked_reason'] = 'suporte'
            changed = True
        if changed:
            save_stock(stock)

    @bp.post('/api/loja/suporte')
    def request_support():
        host_guard()
        data = request.get_json(silent=True) or {}
        if not isinstance(data, dict):
            return jsonify(success=False, message='Dados inválidos.'), 400
        current_email = _clean(data.get('current_email') or data.get('email')).lower()
        order_id = _clean(data.get('order_id'), 120)
        if not current_email or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', current_email):
            return jsonify(success=False, message='Informe o email da conta que está com problema.'), 400

        # O cliente precisa confirmar que testou o login antes de trocar. Sem
        # isso a troca não acontece — evita pedido por engano e troca em massa.
        if data.get('confirmed_checked') is not True:
            return jsonify(success=False, code='confirmacao_obrigatoria',
                           message=('Confirme que você testou o login e que ele realmente '
                                    'não funciona antes de solicitar a troca.')), 400

        orders = load_orders()
        matches = candidates_for(orders, current_email, order_id)
        if not matches:
            # Email já trocado? Avisa em vez do genérico "compra não encontrada".
            if any(_was_previous_email(o, current_email, order_id) for o in orders
                   if isinstance(o, dict)):
                return jsonify(success=False, message=MESSAGE_OLD_EMAIL, code='email_antigo'), 404
            return jsonify(success=False, message=MESSAGE_NO_ORDER), 404
        order = matches[0]

        # Prazo: 30 dias contados da compra. Passou disso, não há troca.
        if not access_active(order):
            return jsonify(success=False, message=MESSAGE_OUT_OF_WINDOW,
                           code='fora_do_prazo',
                           access_expires_at=access_expires_at(order),
                           access_days_left=0), 403

        if order.get('support_pending'):
            return jsonify(success=False, message='Este pedido já está em atendimento de suporte.'), 409
        if not _throttle(str(order.get('id')) + '|' + current_email):
            return jsonify(success=False,
                           message='Você já pediu suporte agora há pouco. Aguarde alguns minutos.'), 429

        product_id = order.get('product_id')
        new_item = take_support_item(data_dir, product_id)
        source = 'suporte'
        if not new_item and callable(next_stock_item) and product_id:
            # Never leave a paying customer stranded when the support stock is empty.
            new_item = next_stock_item(product_id)
            source = 'venda'
        if not new_item or not new_item.get('email') or not new_item.get('password'):
            return jsonify(success=False, message=MESSAGE_NO_STOCK, code='sem_estoque'), 409

        when = _now()
        previous_email = _clean(order.get('delivered_email')).lower()
        previous_password = str(order.get('delivered_password') or '')

        # 1. Revoke the individual link already delivered to this customer.
        order['code_access_nonce'] = os.urandom(32).hex()
        order['code_link_revoked_at'] = when

        # 2. Deliver the new login.
        order['delivered_email'] = _clean(new_item.get('email')).lower()
        order['delivered_password'] = str(new_item.get('password') or '')
        order['delivered_note'] = str(new_item.get('note') or order.get('delivered_note') or '')
        order['support_last_at'] = when
        order['support_source'] = source

        history = order.get('support_requests')
        history = history if isinstance(history, list) else []
        history.append({
            'at': when,
            'previous_email': previous_email,
            'previous_password': previous_password,
            'new_email': order['delivered_email'],
            'new_password': order['delivered_password'],
            'stock_item_id': new_item.get('id'),
            'source': source,
            # Registro de que o cliente declarou ter testado o login antes da troca.
            'confirmed_checked': True,
        })
        order['support_requests'] = history[-10:]

        # 3. Bookkeeping on the stock the new login came from.
        if source == 'venda':
            stock = load_stock()
            for item in stock.get(product_id) or []:
                if isinstance(item, dict) and item.get('id') == new_item.get('id'):
                    item['delivered_to'] = order.get('customer_email')
                    item['order_id'] = order.get('id')
                    break
            save_stock(stock)
        else:
            support = load_support_stock(data_dir)
            for item in support.get(product_id) or []:
                if isinstance(item, dict) and item.get('id') == new_item.get('id'):
                    item['delivered_to'] = order.get('customer_email')
                    item['order_id'] = order.get('id')
                    break
            save_support_stock(data_dir, support)
        mark_old_stock_item(product_id, order.get('id'), when)

        for index, existing in enumerate(orders):
            if isinstance(existing, dict) and existing.get('id') == order.get('id'):
                orders[index] = order
                break
        save_orders(orders)

        # 4. Announce on Telegram (no password and no code link).
        notified = True
        try:
            notify(format_support(order, previous_email, order['delivered_email'], when))
        except Exception:
            notified = False

        payload = public_delivery_fields(order)
        expires = access_expires_at(order)
        return jsonify(success=True, order_id=order.get('id'),
                       product_name=order.get('product_name'),
                       previous_email=previous_email,
                       delivered_email=order['delivered_email'],
                       delivered_password=order['delivered_password'],
                       delivered_note=order.get('delivered_note'),
                       delivered_code_link=payload.get('delivered_code_link'),
                       support_at=when, support_at_label=_brt(when),
                       support_source=source, telegram_notified=notified,
                       access_expires_at=expires,
                       access_days_left=access_days_left(order),
                       access_expires_label=_brt(expires) if expires else '',
                       message='Link anterior cancelado. Enviamos um novo login e um novo link.')

    # ── Admin: dedicated support stock ──────────────────────────────────────

    def products_list():
        if not callable(load_products):
            return []
        try:
            found = load_products()
        except Exception:
            return []
        return [p for p in (found or []) if isinstance(p, dict)]

    @bp.get('/api/admin/loja/suporte-produtos')
    @admin_only
    def admin_support_products():
        support = load_support_stock(data_dir)
        rows = []
        for product in products_list():
            items = [i for i in (support.get(product.get('id')) or []) if isinstance(i, dict)]
            rows.append({
                'id': product.get('id'),
                'name': product.get('name'),
                'emoji': product.get('emoji'),
                'available': sum(1 for i in items if not i.get('used')),
                'total': len(items),
                'delivered': sum(1 for i in items if i.get('used')),
            })
        return jsonify(success=True, products=rows)

    @bp.get('/api/admin/loja/estoque-suporte/<product_id>')
    @admin_only
    def admin_support_stock_list(product_id):
        support = load_support_stock(data_dir)
        items = [i for i in (support.get(product_id) or []) if isinstance(i, dict)]
        return jsonify(success=True, items=items)

    @bp.post('/api/admin/loja/estoque-suporte/<product_id>')
    @admin_only
    def admin_support_stock_add(product_id):
        data = request.get_json(silent=True) or {}
        if not isinstance(data, dict):
            return jsonify(success=False, message='Dados inválidos.'), 400
        email_acc = _clean(data.get('email')).lower()
        password = str(data.get('password') or '').strip()[:200]
        note = _clean(data.get('note'), 200)
        if not email_acc or not password:
            return jsonify(success=False, message='Informe email e senha do acesso.'), 400
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email_acc):
            return jsonify(success=False, message='Email inválido.'), 400
        products = products_list()
        if products and not any(p.get('id') == product_id for p in products):
            return jsonify(success=False, message='Produto não encontrado.'), 404
        with _lock:
            support = load_support_stock(data_dir)
            items = [i for i in (support.get(product_id) or []) if isinstance(i, dict)]
            if any(_clean(i.get('email')).lower() == email_acc and not i.get('used') for i in items):
                return jsonify(success=False, message='Esse email já está no estoque de suporte.'), 409
            new_item = {
                'id': 'sup-' + os.urandom(8).hex(),
                'email': email_acc,
                'password': password,
                'note': note,
                'used': False,
                'used_at': None,
                'delivered_to': None,
                'order_id': None,
                'created_at': _now(),
            }
            items.append(new_item)
            support[product_id] = items
            save_support_stock(data_dir, support)
        return jsonify(success=True, item=new_item), 201

    @bp.delete('/api/admin/loja/estoque-suporte/<product_id>/<item_id>')
    @admin_only
    def admin_support_stock_delete(product_id, item_id):
        with _lock:
            support = load_support_stock(data_dir)
            items = [i for i in (support.get(product_id) or []) if isinstance(i, dict)]
            kept = [i for i in items if i.get('id') != item_id]
            if len(kept) == len(items):
                return jsonify(success=False, message='Item não encontrado.'), 404
            support[product_id] = kept
            save_support_stock(data_dir, support)
        return jsonify(success=True)

    @bp.post('/api/admin/loja/estoque-suporte/<product_id>/<item_id>/reset')
    @admin_only
    def admin_support_stock_reset(product_id, item_id):
        with _lock:
            support = load_support_stock(data_dir)
            items = [i for i in (support.get(product_id) or []) if isinstance(i, dict)]
            for item in items:
                if item.get('id') != item_id:
                    continue
                item['used'] = False
                item['used_at'] = None
                item['delivered_to'] = None
                item['order_id'] = None
                support[product_id] = items
                save_support_stock(data_dir, support)
                return jsonify(success=True)
        return jsonify(success=False, message='Item não encontrado.'), 404

    @bp.get('/api/admin/loja/suporte-historico')
    @admin_only
    def admin_support_history():
        rows = []
        for order in load_orders():
            if not isinstance(order, dict):
                continue
            history = order.get('support_requests')
            if not isinstance(history, list):
                continue
            for entry in history:
                if not isinstance(entry, dict):
                    continue
                rows.append({
                    'order_id': order.get('id'),
                    'product_name': order.get('product_name'),
                    'customer_email': order.get('customer_email'),
                    'previous_email': entry.get('previous_email'),
                    'new_email': entry.get('new_email'),
                    'at': entry.get('at'),
                    'at_label': _brt(entry.get('at') or 0),
                    'source': entry.get('source'),
                })
        rows.sort(key=lambda row: row.get('at') or 0, reverse=True)
        return jsonify(success=True, items=rows[:200])

    @bp.after_request
    def private_headers(response):
        if store_host_enabled() and request.path.startswith(
                ('/api/loja/suporte', '/api/admin/loja/suporte', '/api/admin/loja/estoque-suporte')):
            response.headers['Cache-Control'] = 'no-store'
            response.headers['Referrer-Policy'] = 'no-referrer'
            response.headers['X-Robots-Tag'] = 'noindex, nofollow'
        return response

    app.register_blueprint(bp)
