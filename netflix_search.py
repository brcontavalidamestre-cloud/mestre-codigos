"""Read-only multi-filter streaming lookup for individual bearer links only.

Generalized to any streaming service: the sender domain and search window are
passed in, so Netflix and Disney+ can each use their own sender. Reuse the
application's registered subject/body filters and exact-email guard, but use
private IMAP connections so simultaneous clients cannot switch folders on one
shared cached connection.
"""
import imaplib
import time
from datetime import datetime, timedelta, timezone


def _config_senders(cfg):
    """Todos os remetentes declarados por uma plataforma, normalizados."""
    out = []
    for value in [cfg.get('from_keyword')] + list(cfg.get('from_keywords') or []):
        value = str(value or '').strip().lower()
        if value and value not in out:
            out.append(value)
    return out


def make_batch_search(configs, get_accounts, batch_search, fetch_extract, spam_boxes, body_extract,
                      from_keyword='netflix.com', from_keywords=None):
    """Build a collector bound to one or more sender domains.

    ``from_keywords`` permite que um serviço com mais de um remetente (a
    Disney+, por exemplo: disneyplus.com e disneyaccount.com) seja procurado por
    todos eles. Sem isso, o código enviado pelo remetente secundário nunca era
    encontrado — o cliente via "nenhum código" mesmo com o email na caixa.
    """
    senders = []
    for value in [from_keyword] + list(from_keywords or []):
        value = str(value or '').strip().lower()
        if value and value not in senders:
            senders.append(value)

    def collect(user_email, platforms):
        allowed = [p for p in platforms
                   if p in configs and set(_config_senders(configs[p])) & set(senders)]
        found, errors = {}, []
        successful_accounts = 0
        accounts, seen_accounts = [], set()
        for account in get_accounts():
            key = (str(account.get('server', '')).lower(), str(account.get('port', '993')),
                   str(account.get('user', '')).lower(), account.get('password', ''))
            if key not in seen_accounts:
                seen_accounts.add(key)
                accounts.append(account)
        if not accounts:
            return [], ['No mailbox configured']
        since = (datetime.now(timezone.utc) - timedelta(days=2)).strftime('%d-%b-%Y')
        started = time.monotonic()
        for account in accounts:
            mail = None
            try:
                if time.monotonic() - started > 60:
                    errors.append('Lookup time limit reached')
                    break
                mail = imaplib.IMAP4_SSL(account['server'], int(account.get('port', 993)), timeout=8)
                mail.login(account['user'], account['password'])
                successful_accounts += 1
                boxes = ['INBOX']
                for box in spam_boxes(mail, account):
                    if box and box not in boxes:
                        boxes.append(box)
                missing = {key: configs[key] for key in allowed if key not in found}
                seen_ids = set()
                for sender in senders:
                    for box in boxes:
                        if not missing or time.monotonic() - started > 60:
                            break
                        matched = batch_search(mail, box, sender, missing, seen_ids,
                                               use_date_filter=True, since_date=since,
                                               max_age_minutes=15, max_emails=120)
                        for mailbox, platform, eid in matched:
                            if time.monotonic() - started > 60:
                                break
                            if platform not in missing:
                                continue
                            code, link = fetch_extract(mail, mailbox, eid, platform, user_email)
                            if code or link:
                                found[platform] = {'platform': platform, 'code': code, 'link': link}
                                missing.pop(platform, None)
                # Preserve the existing body-keyword fallback for forwarded codes.
                if not found and time.monotonic() - started < 50:
                    for platform, cfg in list(missing.items()):
                        if not cfg.get('body_keywords'):
                            continue
                        for sender in senders:
                            code, link = body_extract(mail, 'INBOX', sender, platform, user_email,
                                                      since_date=since, max_emails=20)
                            if code or link:
                                found[platform] = {'platform': platform, 'code': code, 'link': link}
                                break
                if len(found) == len(allowed):
                    break
            except Exception:
                # Never expose server names, usernames, passwords, or IMAP details.
                errors.append('Mailbox lookup failed')
            finally:
                if mail is not None:
                    try:
                        mail.logout()
                    except Exception:
                        pass
        # One unavailable legacy mailbox must not turn an otherwise empty,
        # successful lookup in the configured mailboxes into a service error.
        return [found[p] for p in allowed if p in found], errors if found or not successful_accounts else []
    return collect


def make_netflix_batch_search(configs, get_accounts, batch_search, fetch_extract, spam_boxes, body_extract):
    """Backwards-compatible Netflix collector (sender netflix.com)."""
    return make_batch_search(configs, get_accounts, batch_search, fetch_extract,
                            spam_boxes, body_extract, from_keyword='netflix.com')


# A Disney+/MyDisney manda código de dois remetentes diferentes:
#   - disneyplus.com      (disneyplus.com, mail2.disneyplus.com ...)
#   - disneyaccount.com   (member.services@disneyaccount.com, MyDisney)
# Procurar apenas o primeiro fazia o código nunca ser encontrado quando o
# email chegava pelo segundo.
DISNEY_SENDERS = ('disneyplus.com', 'disneyaccount.com')


def make_disney_batch_search(configs, get_accounts, batch_search, fetch_extract, spam_boxes, body_extract):
    """Disney+ collector (senders disneyplus.com e disneyaccount.com)."""
    return make_batch_search(configs, get_accounts, batch_search, fetch_extract,
                            spam_boxes, body_extract,
                            from_keyword=DISNEY_SENDERS[0], from_keywords=list(DISNEY_SENDERS[1:]))
