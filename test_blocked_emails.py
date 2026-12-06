"""Teste do recurso de emails bloqueados (H1..H4)."""
import os
import sqlite3
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from flask import Flask, session
import netflix_links

HOST = netflix_links.HOST
BASE = 'https://' + HOST

passed = failed = 0


def check(label, cond, extra=''):
    global passed, failed
    if cond:
        passed += 1
        print('  PASS  ' + label)
    else:
        failed += 1
        print('  FAIL  ' + label + ((' :: ' + str(extra)) if extra else ''))


def build_app(data_dir):
    app = Flask(__name__, static_folder='static')
    app.secret_key = 'test-secret'
    app.config['SERVER_NAME'] = HOST
    app.config['PREFERRED_URL_SCHEME'] = 'https'
    netflix_links.register_links(app, data_dir, lambda e, p: (None, None, None, None),
                                 search_alls={})
    return app


def login_principal(client):
    with client.session_transaction() as sess:
        sess['logged_in'] = True
        sess['role'] = 'admin'
        sess['username'] = 'admin'


def login_manager(client, admin_id, version=1):
    with client.session_transaction() as sess:
        sess.clear()
        sess['netflix_admin_id'] = admin_id
        sess['netflix_admin_version'] = version
        sess['netflix_admin_expires'] = int(time.time()) + 3600


def main():
    tmp = tempfile.mkdtemp(prefix='nfl-block-')
    data_dir = os.path.join(tmp, 'data')
    os.makedirs(data_dir, exist_ok=True)

    # ---- Banco legado: só links + netflix_admins, SEM blocked_emails ----
    db_file = os.path.join(data_dir, 'netflix_links.sqlite3')
    legacy = sqlite3.connect(db_file)
    legacy.execute('''CREATE TABLE links (
        email TEXT NOT NULL, service TEXT NOT NULL DEFAULT 'netflix',
        token TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        last_query REAL NOT NULL DEFAULT 0, owner TEXT NOT NULL DEFAULT '',
        client_name TEXT NOT NULL DEFAULT '', expires_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (email, service))''')
    legacy.execute('''CREATE TABLE netflix_admins (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL, password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1,
        active INTEGER NOT NULL DEFAULT 1)''')
    legacy.execute("INSERT INTO netflix_admins VALUES('mgr1','joao','João','x',1,1,1)")
    legacy.execute("INSERT INTO netflix_admins VALUES('mgr2','maria','Maria','x',1,1,1)")
    legacy.commit()

    now = int(time.time())
    row_legacy = [('antigo@cliente.com', 'netflix', 'T' * 43, 'digest-antigo', now, now, 0, 'mgr1', 'Cliente Antigo', 0)]
    legacy.executemany('INSERT INTO links VALUES(?,?,?,?,?,?,?,?,?,?)', row_legacy)
    legacy.commit()
    legacy.close()

    app = build_app(data_dir)

    with app.test_client() as c:
        print('\n[1] Migração não destrutiva (banco legado sem blocked_emails)')
        login_principal(c)
        r = c.get('/api/admin/blocked-emails')
        check('GET /api/admin/blocked-emails responde 200', r.status_code == 200, r.status_code)
        check('lista começa vazia', r.get_json().get('items') == [], r.get_json())

        conn = sqlite3.connect(db_file)
        tables = {t[0] for t in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        check('tabela blocked_emails criada', 'blocked_emails' in tables, tables)
        kept = conn.execute("SELECT email FROM links").fetchall()
        check('link legado preservado', kept == [('antigo@cliente.com',)], kept)
        conn.close()

        print('\n[2] Criar links para clientes de dois sub-admins + principal')
        # principal cria link de sub-admin? não: cada gerente cria o seu.
        login_manager(c, 'mgr1')
        r = c.post('/api/admin/netflix-links', json={'email': 'vitima1@cliente.com', 'service': 'netflix',
                                                    'client_name': 'Vítima 1'})
        check('mgr1 cria link netflix', r.status_code == 201, r.get_json())
        r = c.post('/api/admin/netflix-links', json={'email': 'vitima1@cliente.com', 'service': 'disney',
                                                    'client_name': 'Vítima 1'})
        check('mgr1 cria link disney do mesmo email', r.status_code == 201, r.get_json())
        login_manager(c, 'mgr2')
        r = c.post('/api/admin/netflix-links', json={'email': 'vitima2@cliente.com', 'service': 'netflix',
                                                    'client_name': 'Vítima 2'})
        check('mgr2 cria link netflix', r.status_code == 201, r.get_json())

        login_manager(c, 'mgr1')
        r = c.get('/api/admin/netflix-links?service=netflix')
        emails = [i['email'] for i in r.get_json()['items']]
        check('painel do mgr1 lista o email novo', 'vitima1@cliente.com' in emails, emails)

        print('\n[3] Bloquear email já vinculado -> desvincula o cliente (H4/H1)')
        login_principal(c)
        r = c.post('/api/admin/blocked-emails',
                   json={'emails': 'vitima1@cliente.com\nvitima2@cliente.com'})
        body = r.get_json()
        check('POST bloqueio 200', r.status_code == 200, body)
        check('2 emails adicionados', sorted(body['added']) == ['vitima1@cliente.com', 'vitima2@cliente.com'],
              body['added'])
        check('2 clientes desvinculados', len(body['unlinked']) == 2, body['unlinked'])
        v1 = [u for u in body['unlinked'] if u['email'] == 'vitima1@cliente.com'][0]
        check('vitima1 tinha os 2 serviços', sorted(v1['services']) == ['Disney+', 'Netflix'], v1)
        check('nome do cliente registrado', v1['client_name'] == 'Vítima 1', v1)

        conn = sqlite3.connect(db_file)
        left = conn.execute("SELECT email FROM links WHERE email LIKE 'vitima%'").fetchall()
        check('linhas de link foram removidas', left == [], left)
        check('link legado continua intacto',
              conn.execute("SELECT COUNT(*) FROM links WHERE email='antigo@cliente.com'").fetchone()[0] == 1)
        conn.close()

        login_manager(c, 'mgr1')
        r = c.get('/api/admin/netflix-links?service=netflix')
        emails = [i['email'] for i in r.get_json()['items']]
        check('painel do mgr1 perdeu o email bloqueado', 'vitima1@cliente.com' not in emails, emails)
        check('link legado do mgr1 segue no painel', 'antigo@cliente.com' in emails, emails)

        print('\n[4] Bloqueio impede novo vínculo (H3)')
        r = c.post('/api/admin/netflix-links', json={'email': 'vitima1@cliente.com', 'service': 'netflix'})
        check('individual recusado com 409', r.status_code == 409, r.status_code)
        check('mensagem menciona lista de bloqueados',
              'bloqueados' in (r.get_json().get('message') or ''), r.get_json())

        login_manager(c, 'mgr2')
        r = c.post('/api/admin/netflix-links', json={'service': 'netflix',
                                                    'emails': 'vitima1@cliente.com\nnovo@cliente.com'})
        body = r.get_json()
        check('lote: só o email permitido entra', body['created'] == 1, body)
        check('lote: bloqueado listado em blocked_emails',
              body.get('blocked_emails') == ['vitima1@cliente.com'], body.get('blocked_emails'))

        print('\n[5] Bloqueio global: principal também é barrado')
        login_principal(c)
        r = c.post('/api/admin/netflix-links', json={'email': 'vitima2@cliente.com', 'service': 'disney'})
        check('principal recusado com 409', r.status_code == 409, r.status_code)

        print('\n[6] Bloquear email que não existe / já bloqueado')
        r = c.post('/api/admin/blocked-emails', json={'emails': 'vitima2@cliente.com\nfantasma@x.com'})
        body = r.get_json()
        check('vitima2 já estava', body['already'] == ['vitima2@cliente.com'], body['already'])
        check('fantasma adicionado', body['added'] == ['fantasma@x.com'], body['added'])
        check('fantasma sem desvínculo', body['unlinked'] == [], body['unlinked'])

        print('\n[7] Email inválido recusado')
        r = c.post('/api/admin/blocked-emails', json={'emails': 'sem-arroba'})
        check('400 para email inválido', r.status_code == 400, r.status_code)

        print('\n[8] Desbloquear NÃO devolve o link antigo')
        r = c.post('/api/admin/blocked-emails/delete',
                   json={'emails': ['vitima1@cliente.com']})
        body = r.get_json()
        check('desbloqueio 200', r.status_code == 200, body)
        check('removido da lista', body['removed'] == ['vitima1@cliente.com'], body['removed'])
        check('não informa links restaurados', 'restored' not in body, body)
        check('mensagem avisa que o link não volta',
              'novo' in (body.get('message') or '').lower(), body.get('message'))
        conn = sqlite3.connect(db_file)
        cnt = conn.execute("SELECT COUNT(*) FROM links WHERE email='vitima1@cliente.com'").fetchone()[0]
        check('link NÃO voltou para o painel', cnt == 0, cnt)
        conn.close()

        login_manager(c, 'mgr1')
        r = c.get('/api/admin/netflix-links?service=netflix')
        emails = [i['email'] for i in r.get_json()['items']]
        check('painel do mgr1 continua sem o email', 'vitima1@cliente.com' not in emails, emails)

        print('\n[8.1] Desbloqueado, o email pode ser vinculado de novo (link novo)')
        r = c.post('/api/admin/netflix-links', json={'email': 'vitima1@cliente.com', 'service': 'netflix',
                                                     'client_name': 'Vítima 1'})
        check('gera link novo após desbloquear', r.status_code == 201, r.get_json())
        conn = sqlite3.connect(db_file)
        cnt = conn.execute("SELECT COUNT(*) FROM links WHERE email='vitima1@cliente.com'").fetchone()[0]
        conn.close()
        check('agora tem 1 link', cnt == 1, cnt)

        print('\n[9] Depois de desbloqueado, o vínculo volta a ser aceito')
        login_manager(c, 'mgr2')
        r = c.post('/api/admin/netflix-links', json={'email': 'vitima1@cliente.com', 'service': 'netflix'})
        check('409 por conflito de dono (não por bloqueio)', r.status_code == 409, r.status_code)
        check('mensagem é de outro acesso',
              'outro acesso' in (r.get_json().get('message') or ''), r.get_json())

        print('\n[10] Sub-admin não acessa a lista (somente principal)')
        r = c.get('/api/admin/blocked-emails')
        check('403 para sub-admin', r.status_code == 403, r.status_code)
        r = c.post('/api/admin/blocked-emails', json={'emails': 'x@y.com'})
        check('403 no POST para sub-admin', r.status_code == 403, r.status_code)

        print('\n[11] Token arquivado continua sendo restaurado com o mesmo link')
        conn = sqlite3.connect(db_file)
        tok = conn.execute("SELECT removed_links FROM blocked_emails WHERE email='vitima2@cliente.com'").fetchone()
        conn.close()
        archived = __import__('json').loads(tok[0]) if tok else None
        check('arquivo do bloqueio guarda o token', bool(archived and archived[0].get('token')),
              (archived or [])[:1])

    # ============ Bloqueio por serviço (Netflix / Disney+ / os dois) ============
    with app.test_client() as c:
        print('\n[12] Bloqueio só no Netflix não atinge o Disney+')
        login_manager(c, 'mgr1')
        r = c.post('/api/admin/netflix-links', json={'email': 'escopo@cliente.com',
                                                     'service': 'netflix',
                                                     'client_name': 'Cliente Escopo'})
        check('cria link netflix', r.status_code == 201, r.get_json())
        r = c.post('/api/admin/netflix-links', json={'email': 'escopo@cliente.com',
                                                     'service': 'disney',
                                                     'client_name': 'Cliente Escopo'})
        check('cria link disney', r.status_code == 201, r.get_json())

        login_principal(c)
        r = c.post('/api/admin/blocked-emails',
                   json={'emails': 'escopo@cliente.com', 'services': ['netflix']})
        body = r.get_json()
        check('bloqueio criado com escopo netflix', r.status_code == 200, body)
        check('só 1 serviço desvinculado', len(body['unlinked']) == 1, body['unlinked'])
        check('serviço desvinculado é Netflix',
              body['unlinked'][0]['services'] == ['Netflix'], body['unlinked'])
        conn = sqlite3.connect(db_file)
        restou = conn.execute(
            "SELECT service FROM links WHERE email='escopo@cliente.com'").fetchall()
        conn.close()
        check('link do Disney+ continua vinculado', restou == [('disney',)], restou)

        print('\n[13] Netflix bloqueado / Disney+ liberado')
        login_manager(c, 'mgr1')
        r = c.post('/api/admin/netflix-links', json={'email': 'escopo@cliente.com', 'service': 'netflix'})
        check('netflix recusado 409', r.status_code == 409, r.status_code)
        check('mensagem cita o serviço Netflix',
              'Netflix' in (r.get_json().get('message') or ''), r.get_json())
        r = c.post('/api/admin/netflix-links', json={'email': 'escopo2@cliente.com', 'service': 'disney'})
        check('outro email no Disney+ é aceito', r.status_code == 201, r.get_json())

        print('\n[14] Ampliar o bloqueio para os dois serviços')
        login_principal(c)
        r = c.post('/api/admin/blocked-emails',
                   json={'emails': 'escopo@cliente.com', 'services': ['netflix', 'disney']})
        body = r.get_json()
        check('bloqueio ampliado', r.status_code == 200, body)
        check('email entra em updated', body['updated'] == ['escopo@cliente.com'], body)
        check('disney agora desvinculado', len(body['unlinked']) == 1, body['unlinked'])
        items = c.get('/api/admin/blocked-emails').get_json()['items']
        item = [i for i in items if i['email'] == 'escopo@cliente.com'][0]
        check('payload marca bloqueio em todos', item['all_services'] is True, item)
        check('rótulo "Netflix e Disney+"', item['services_label'] == 'Netflix e Disney+', item)
        login_manager(c, 'mgr1')
        r = c.post('/api/admin/netflix-links', json={'email': 'escopo@cliente.com', 'service': 'disney'})
        check('disney também recusado agora', r.status_code == 409, r.status_code)

        print('\n[15] Reduzir o bloqueio pela rota /scope')
        login_principal(c)
        r = c.post('/api/admin/blocked-emails/scope',
                   json={'email': 'escopo@cliente.com', 'services': ['netflix']})
        body = r.get_json()
        check('/scope responde 200', r.status_code == 200, body)
        check('mensagem: vale para Netflix', 'Netflix' in (body.get('message') or ''), body)
        items = c.get('/api/admin/blocked-emails').get_json()['items']
        item = [i for i in items if i['email'] == 'escopo@cliente.com'][0]
        check('agora só netflix', item['services'] == ['netflix'], item)
        login_manager(c, 'mgr1')
        r = c.post('/api/admin/netflix-links', json={'email': 'escopo@cliente.com', 'service': 'disney'})
        check('disney volta a ser aceito', r.status_code == 201, r.get_json())

        print('\n[16] Bloqueio antigo sem escopo grava em todos os serviços')
        conn = sqlite3.connect(db_file)
        conn.execute("INSERT INTO blocked_emails(email,added_at,added_by,services) "
                     "VALUES('antigo-bloqueio@x.com',1,'admin','')")
        conn.commit()
        conn.close()
        login_principal(c)
        items = c.get('/api/admin/blocked-emails').get_json()['items']
        old = [i for i in items if i['email'] == 'antigo-bloqueio@x.com'][0]
        check('sem escopo = todos os serviços', old['all_services'] is True, old)
        check('lista os dois serviços', set(old['services']) == {'netflix', 'disney'}, old)
        login_manager(c, 'mgr2')
        r = c.post('/api/admin/netflix-links', json={'email': 'antigo-bloqueio@x.com', 'service': 'disney'})
        check('bloqueio antigo barra Disney+', r.status_code == 409, r.status_code)

        print('\n[17] Apagar a lista inteira (botão "Apagar toda a lista")')
        login_manager(c, 'mgr1')
        r = c.post('/api/admin/netflix-links', json={'email': 'limpar1@cliente.com', 'service': 'netflix',
                                                     'client_name': 'Limpar 1'})
        check('cria link limpar1 netflix', r.status_code == 201, r.get_json())
        r = c.post('/api/admin/netflix-links', json={'email': 'limpar2@cliente.com', 'service': 'disney',
                                                     'client_name': 'Limpar 2'})
        check('cria link limpar2 disney', r.status_code == 201, r.get_json())

        login_principal(c)
        r = c.post('/api/admin/blocked-emails',
                   json={'emails': 'limpar1@cliente.com\nlimpar2@cliente.com\nlimpar3@cliente.com'})
        check('3 emails bloqueados', len(r.get_json()['added']) == 3, r.get_json())
        total_antes = len(c.get('/api/admin/blocked-emails').get_json()['items'])
        check('lista tem mais de 3 itens antes de limpar', total_antes >= 3, total_antes)

        print('\n[17.1] Sub-admin não pode limpar')
        login_manager(c, 'mgr1')
        r = c.post('/api/admin/blocked-emails/clear', json={})
        check('403 para sub-admin no /clear', r.status_code == 403, r.status_code)

        print('\n[17.2] Limpar a lista NÃO devolve os links')
        login_principal(c)
        r = c.post('/api/admin/blocked-emails/clear', json={})
        body = r.get_json()
        check('/clear responde 200', r.status_code == 200, body)
        check('apagou todos os itens', body['removed'] == total_antes, (body, total_antes))
        check('lista ficou vazia', c.get('/api/admin/blocked-emails').get_json()['items'] == [],
              c.get('/api/admin/blocked-emails').get_json())
        check('mensagem avisa que os links não voltam',
              'não foram devolvidos' in (body.get('message') or ''), body.get('message'))
        conn = sqlite3.connect(db_file)
        voltou = conn.execute(
            "SELECT service FROM links WHERE email IN ('limpar1@cliente.com','limpar2@cliente.com')"
        ).fetchall()
        conn.close()
        check('nenhum link foi devolvido', voltou == [], voltou)

        login_manager(c, 'mgr1')
        r = c.get('/api/admin/netflix-links?service=netflix')
        emails = [i['email'] for i in r.get_json()['items']]
        check('limpar1 continua fora do painel do mgr1', 'limpar1@cliente.com' not in emails, emails)

        print('\n[17.3] Depois de limpar, o email pode ser vinculado de novo')
        r = c.post('/api/admin/netflix-links', json={'email': 'limpar1@cliente.com', 'service': 'netflix',
                                                     'client_name': 'Limpar 1'})
        check('gera link novo depois de limpar', r.status_code == 201, r.get_json())
        login_principal(c)
        r = c.post('/api/admin/blocked-emails',
                   json={'emails': 'limpar1@cliente.com', 'services': ['disney']})
        check('bloqueio novo aceito', r.status_code == 200, r.get_json())
        items = c.get('/api/admin/blocked-emails').get_json()['items']
        check('lista tem só 1 item', len(items) == 1, items)
        check('escopo disney', items[0]['services'] == ['disney'], items)
        conn = sqlite3.connect(db_file)
        restou = conn.execute(
            "SELECT service FROM links WHERE email='limpar1@cliente.com'").fetchall()
        conn.close()
        check('netflix do limpar1 continua vinculado', restou == [('netflix',)], restou)

        print('\n[18.1] Cadastro de clientes: começa vazio e é só do principal')
        r = c.get('/api/admin/clients')
        check('GET /api/admin/clients responde 200', r.status_code == 200, r.status_code)
        check('cadastro começa vazio', r.get_json().get('items') == [], r.get_json())
        login_manager(c, 'mgr1')
        check('sub-admin recebe 403 no cadastro', c.get('/api/admin/clients').status_code == 403)
        check('sub-admin não cria cliente',
              c.post('/api/admin/clients', json={'name': 'X', 'emails': 'x@y.com'}).status_code == 403)
        login_principal(c)

        print('\n[18.2] Criar cliente com nome, lista de emails, serviço e datas')
        r = c.post('/api/admin/clients', json={
            'name': 'João Silva',
            'service': 'netflix',
            'notes': 'pagou até dia 10',
            'emails': 'joao1@cliente.com\njoao2@cliente.com'
        })
        check('POST cria cliente (201)', r.status_code == 201, r.get_json())
        created = r.get_json()
        check('2 emails cadastrados', created.get('added') == 2, created.get('added'))
        client_id = created['item']['id']
        check('nome gravado', created['item']['name'] == 'João Silva', created['item']['name'])
        servicos = {e['service'] for e in created['item']['emails']}
        check('serviço netflix nos emails', servicos == {'netflix'}, servicos)
        check('nome do serviço legível',
              all(e['service_name'] == 'Netflix' for e in created['item']['emails']),
              created['item']['emails'])

        r = c.post('/api/admin/clients', json={
            'name': 'Maria Disney',
            'service': 'disney',
            'emails': [{'email': 'maria1@cliente.com', 'service': 'disney',
                        'started_at': '2026-01-10', 'due_at': '2026-02-10'}]
        })
        check('cliente Disney+ criado', r.status_code == 201, r.get_json())
        maria = r.get_json()['item']
        maria_email = maria['emails'][0]
        check('serviço disney gravado', maria_email['service'] == 'disney', maria_email)
        check('data de início formatada', maria_email['started_at'] == '10/01/2026', maria_email)
        check('data de vencimento formatada', maria_email['due_at'] == '10/02/2026', maria_email)
        check('vencimento contado em dias', isinstance(maria_email['days_left'], int), maria_email)

        r = c.post('/api/admin/clients', json={'name': '', 'emails': 'a@b.com'})
        check('cliente sem nome é recusado (400)', r.status_code == 400, r.get_json())
        r = c.post('/api/admin/clients', json={'name': 'Sem Email', 'emails': ''})
        check('cliente sem email é aceito ou recusado sem quebrar', r.status_code in (201, 400),
              r.status_code)

        print('\n[18.3] Listagem traz cliente com emails e datas')
        r = c.get('/api/admin/clients')
        nomes = {i['name'] for i in r.get_json()['items']}
        check('os dois clientes aparecem', {'João Silva', 'Maria Disney'} <= nomes, nomes)
        joao = [i for i in r.get_json()['items'] if i['name'] == 'João Silva'][0]
        check('emails do João na listagem', len(joao['emails']) == 2, joao['emails'])
        check('contador de emails', joao['email_count'] == 2, joao['email_count'])

        print('\n[18.4] Editar datas de um email do cadastro')
        target = joao['emails'][0]
        r = c.post('/api/admin/clients/emails/update',
                   json={'id': target['id'], 'started_at': '2026-03-01', 'due_at': '2026-04-01'})
        check('datas atualizadas (200)', r.status_code == 200, r.get_json())
        item = r.get_json()['item']
        check('início atualizado', item['started_at'] == '01/03/2026', item)
        check('vencimento atualizado', item['due_at'] == '01/04/2026', item)
        r = c.post('/api/admin/clients/emails/update', json={'id': target['id'], 'started_at': '', 'due_at': ''})
        check('datas podem ser limpas', r.status_code == 200 and r.get_json()['item']['due_at'] == '',
              r.get_json())

        print('\n[18.5] Substituir email antigo pelo novo (cadastro + link)')
        login_principal(c)
        r = c.post('/api/admin/netflix-links', json={'email': 'troca-velho@cliente.com', 'service': 'netflix',
                                                     'client_name': 'Substituição'})
        check('link criado para o email antigo', r.status_code == 201, r.get_json())
        url_antiga = r.get_json()['item']['url']
        token_antigo = url_antiga.rsplit('#', 1)[-1]
        r = c.post('/api/admin/clients', json={'name': 'Cliente Troca', 'service': 'netflix',
                                               'emails': 'troca-velho@cliente.com'})
        check('cliente de troca criado', r.status_code == 201, r.get_json())
        troca_id = r.get_json()['item']['id']

        r = c.post('/api/admin/clients/replace',
                   json={'id': troca_id, 'old_email': 'troca-velho@cliente.com', 'new_email': 'troca-novo@cliente.com'})
        body = r.get_json()
        check('substituição aceita (200)', r.status_code == 200, body)
        check('cadastro aponta para o email novo',
              [e['email'] for e in body['client']['emails']] == ['troca-novo@cliente.com'], body['client'])
        check('1 link movido', len(body['moved_links']) == 1, body['moved_links'])
        check('link mantém o mesmo token', body['moved_links'][0]['url'].endswith('#' + token_antigo),
              body['moved_links'])
        conn = sqlite3.connect(db_file)
        linhas = conn.execute("SELECT email FROM links WHERE email IN "
                              "('troca-velho@cliente.com','troca-novo@cliente.com')").fetchall()
        conn.close()
        check('tabela links só tem o email novo', linhas == [('troca-novo@cliente.com',)], linhas)

        print('\n[18.6] Substituição é registrada no histórico')
        r = c.get('/api/admin/clients/replacements')
        hist = r.get_json()['items']
        check('histórico com 1 registro', len(hist) == 1, hist)
        check('histórico: antigo -> novo',
              hist[0]['old_email'] == 'troca-velho@cliente.com' and hist[0]['new_email'] == 'troca-novo@cliente.com', hist)

        print('\n[18.7] Email novo bloqueado não pode ser usado na substituição')
        r = c.post('/api/admin/blocked-emails',
                   json={'emails': 'bloqueado-troca@cliente.com', 'services': ['netflix', 'disney']})
        check('bloqueio do email novo criado', r.status_code == 200, r.get_json())
        r = c.post('/api/admin/clients/replace',
                   json={'id': troca_id, 'old_email': 'troca-novo@cliente.com',
                         'new_email': 'bloqueado-troca@cliente.com'})
        check('substituição recusada (409)', r.status_code == 409, r.get_json())
        check('mensagem fala da lista de bloqueio',
              'bloqueio' in (r.get_json().get('message') or '').lower(), r.get_json())
        conn = sqlite3.connect(db_file)
        continua = conn.execute(
            "SELECT email FROM links WHERE email='troca-novo@cliente.com'").fetchall()
        conn.close()
        check('link continua no email novo (nada mudou)', continua == [('troca-novo@cliente.com',)], continua)

        print('\n[18.8] Substituição sem correspondência responde 404')
        r = c.post('/api/admin/clients/replace',
                   json={'old_email': 'inexistente@cliente.com', 'new_email': 'outro@cliente.com'})
        check('404 quando não há nada para trocar', r.status_code == 404, r.get_json())

        print('\n[18.9] Remover email do cadastro não mexe em links')
        conn = sqlite3.connect(db_file)
        antes = conn.execute("SELECT COUNT(*) FROM links WHERE email='troca-novo@cliente.com'").fetchone()[0]
        conn.close()
        r = c.post('/api/admin/clients/emails/delete', json={'id': body['client']['emails'][0]['id']})
        check('email removido do cadastro (200)', r.status_code == 200, r.get_json())
        conn = sqlite3.connect(db_file)
        depois = conn.execute("SELECT COUNT(*) FROM links WHERE email='troca-novo@cliente.com'").fetchone()[0]
        conn.close()
        check('link do cliente continua intacto', antes == depois == 1, (antes, depois))

        print('\n[18.10] Remover cliente apaga só o cadastro')
        r = c.post('/api/admin/clients/delete', json={'id': troca_id})
        check('cliente removido (200)', r.status_code == 200, r.get_json())
        check('mensagem diz que nenhum link mudou',
              'Nenhum link foi alterado' in (r.get_json().get('message') or ''), r.get_json())
        nomes = {i['name'] for i in c.get('/api/admin/clients').get_json()['items']}
        check('cliente fora da listagem', 'Cliente Troca' not in nomes, nomes)
        conn = sqlite3.connect(db_file)
        sobra = conn.execute("SELECT email FROM links WHERE email='troca-novo@cliente.com'").fetchall()
        orfao = conn.execute("SELECT COUNT(*) FROM client_emails WHERE client_id=?",
                             (troca_id,)).fetchone()[0]
        conn.close()
        check('link sobrevive à remoção do cliente', sobra == [('troca-novo@cliente.com',)], sobra)
        check('emails do cliente removido saíram do cadastro', orfao == 0, orfao)

        print('\n[18.11] Lista grande não é truncada em 200 (caso do cliente real)')
        grande = '\n'.join('lote%d@cliente.com' % i for i in range(232))
        r = c.post('/api/admin/clients', json={'name': 'Cliente Grande', 'service': 'netflix',
                                               'emails': grande})
        check('cliente com 232 emails é criado', r.status_code == 201, r.get_json())
        body_grande = r.get_json()
        check('nada foi truncado: 232 cadastrados', body_grande.get('added') == 232,
              body_grande.get('added'))
        check('email do fim da lista foi salvo',
              any(e['email'] == 'lote231@cliente.com' for e in body_grande['item']['emails']),
              len(body_grande['item']['emails']))
        r = c.post('/api/admin/clients/emails/add', json={
            'id': body_grande['item']['id'], 'service': 'disney',
            'emails': [{'email': 'extra-lote@cliente.com', 'service': 'disney',
                        'due_at': '2026-05-20'}]
        })
        check('adicionar mais emails a um cliente existente', r.status_code == 200, r.get_json())
        check('total passou para 233', len(r.get_json()['item']['emails']) == 233,
              len(r.get_json()['item']['emails']))
        extra = [e for e in r.get_json()['item']['emails'] if e['email'] == 'extra-lote@cliente.com']
        check('email adicionado com data', extra and extra[0]['due_at'] == '20/05/2026', extra)

        print('\n[18.12] Nenhuma tabela antiga foi perdida')
        conn = sqlite3.connect(db_file)
        tables = {t[0] for t in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        conn.close()
        check('clients/client_emails/email_replacements criadas',
              {'clients', 'client_emails', 'email_replacements'} <= tables, tables)
        check('links e blocked_emails continuam lá',
              {'links', 'blocked_emails', 'netflix_admins'} <= tables, tables)

    print('\n================ RESUMO ================')
    print('PASS: %d   FAIL: %d' % (passed, failed))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
