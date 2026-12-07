'use strict';
(async () => {
  if (location.hostname !== 'consulta-codigos-jr7z.onrender.com') return;
  const directPanel = location.pathname === '/admin/netflix-links';
  // On /admin the server already injects one entry bar per service.
  if (!directPanel) return;

  const SERVICES = [
    { key: 'netflix', name: 'Netflix', icon: '🔗', color: '#e24b68', hint: 'somente para códigos Netflix' },
    { key: 'disney', name: 'Disney+', icon: '🏰', color: '#3b8ff0', hint: 'somente para códigos Disney+' }
  ];
  let byKey = {};
  let currentService = 'netflix';

  let identity;
  try {
    identity = await (await fetch('/api/netflix-admin/me', { cache: 'no-store' })).json();
    if (!identity.success) { location.replace('/netflix-admin/login'); return; }
  } catch { return; }

  // A aba de emails bloqueados existe apenas no acesso do administrador principal.
  if (identity.principal) {
    SERVICES.push({ key: 'blocked', name: 'Emails bloqueados', icon: '🚫', color: '#f87171', hint: '' });
    SERVICES.push({ key: 'clients', name: 'Clientes', icon: '👥', color: '#60a5fa', hint: '' });
  }
  byKey = Object.fromEntries(SERVICES.map(item => [item.key, item]));
  const initialParams = new URLSearchParams(location.search);
  currentService = initialParams.get('service');
  if (initialParams.get('tab') === 'blocked' && identity.principal) currentService = 'blocked';
  if (initialParams.get('tab') === 'clients' && identity.principal) currentService = 'clients';
  if (!byKey[currentService]) currentService = 'netflix';

  const back = document.getElementById('nfl-back-link');
  if (back && !identity.principal) {
    back.href = '/netflix-admin/login';
    back.textContent = 'Acesso exclusivo — Links de Acesso';
  }

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/static/netflix-links.css?v=17';
  document.head.append(css);

  const section = document.createElement('section');
  section.className = 'nfl-admin';
  section.innerHTML = `
    <h2>🔗 Links de Acesso</h2>
    <p>Um link exclusivo por email e por serviço. Apenas o administrador pode redefinir os links. Compartilhe cada endereço somente com o respectivo cliente.</p>
    <div class="nfl-tabs" role="tablist" aria-label="Escolha o serviço"></div>
    <div id="nfl-links-wrap">
    <form id="nfl-create">
      <label for="nfl-add-email" id="nfl-add-label">Adicionar vários emails de uma vez</label>
      <textarea id="nfl-add-email" rows="6" maxlength="60000" required placeholder="cliente1@exemplo.com&#10;cliente2@exemplo.com&#10;cliente3@exemplo.com" aria-label="Emails dos clientes"></textarea>
      <small id="nfl-add-help">Até 200 emails por vez. Use um por linha ou separe por vírgula ou ponto e vírgula. Emails já cadastrados mantêm seu link atual.</small>
      <label for="nfl-client-name">Nome do cliente <span style="font-weight:400">(opcional)</span></label>
      <input id="nfl-client-name" type="text" maxlength="80" placeholder="Ex.: João Silva" autocomplete="off">
      <small>Aparece junto ao link para você identificar de quem é cada acesso.</small>
      <label for="nfl-days">Validade do link <span style="font-weight:400">(opcional)</span></label>
      <select id="nfl-days">
        <option value="">Sem prazo</option>
      </select>
      <small>De 1 a 30 dias. Ao terminar o prazo, o link para de funcionar e vai para a aba <strong>Expirados</strong>.</small>
      <button type="submit" id="nfl-create-button">Gerar links para os emails</button>
    </form>
    <label for="nfl-search">Pesquisar email</label>
    <input id="nfl-search" type="search" placeholder="Digite parte do email…">
    <div class="nfl-tabs nfl-status-tabs" role="tablist" aria-label="Situação dos links"></div>
    <div id="nfl-generated" hidden>
      <label for="nfl-generated-url">Emails e links gerados</label>
      <textarea id="nfl-generated-url" rows="8" readonly></textarea>
      <button id="nfl-generated-copy" type="button">Copiar todos os links gerados</button>
    </div>
    <div class="nfl-scroll">
      <table>
        <thead><tr><th>Cliente</th><th>Email</th><th>Situação</th><th>Criado em</th><th>Última redefinição</th><th>Responsável</th><th>Ações</th></tr></thead>
        <tbody id="nfl-rows"></tbody>
      </table>
    </div>
    <button id="nfl-refresh" type="button" class="nfl-secondary">Atualizar lista</button>
    </div>
    <div id="nfl-admin-status" role="status" aria-live="polite"></div>
    <div id="nfl-blocked-wrap" hidden>
      <h3>🚫 Emails bloqueados</h3>
      <p>Estes emails não podem ser vinculados a nenhum cliente, em nenhum acesso. Ao adicionar um email aqui, o cliente que já estava vinculado é desvinculado na hora e o link dele para de funcionar.</p>
      <form id="nfl-blocked-form">
        <label for="nfl-blocked-emails" style="width:100%">Adicionar emails à lista de bloqueio</label>
        <textarea id="nfl-blocked-emails" rows="6" maxlength="60000" required placeholder="bloqueado1@exemplo.com&#10;bloqueado2@exemplo.com" aria-label="Emails a bloquear"></textarea>
        <small style="display:block;width:100%;margin:8px 0;line-height:1.5">Até 200 emails por vez. Use um por linha ou separe por vírgula ou ponto e vírgula.</small>
        <label for="nfl-blocked-service" style="width:100%">Bloquear em qual serviço?</label>
        <select id="nfl-blocked-service" style="box-sizing:border-box;padding:12px;background:#101522;color:#fff;border:1px solid #47536d;border-radius:9px;min-width:220px">
          <option value="all" selected>Netflix e Disney+ (os dois)</option>
          <option value="netflix">Somente Netflix</option>
          <option value="disney">Somente Disney+</option>
        </select>
        <small style="display:block;width:100%;margin:8px 0;line-height:1.5">Escolhendo um serviço só, o cliente continua com o link do outro serviço.</small>
        <button type="submit" id="nfl-blocked-button">Bloquear emails</button>
      </form>
      <label for="nfl-blocked-search" style="margin-top:24px">Pesquisar se o email está na lista</label>
      <input id="nfl-blocked-search" type="search" placeholder="Digite o email ou parte dele…" autocomplete="off">
      <div id="nfl-blocked-verdict" role="status" aria-live="polite"></div>
      <div class="nfl-scroll">
        <table>
          <thead><tr><th>Email bloqueado</th><th>Bloqueado em</th><th>Vale para</th><th>Cliente desvinculado</th><th>Serviços removidos</th><th>Ações</th></tr></thead>
          <tbody id="nfl-blocked-rows"></tbody>
        </table>
      </div>
      <button id="nfl-blocked-refresh" type="button" class="nfl-secondary">Atualizar lista de bloqueados</button>
      <button id="nfl-blocked-clear" type="button" class="nfl-danger">Apagar toda a lista de bloqueio</button>
    </div>
    <div id="nfl-clients-wrap" hidden>
      <h3>👥 Clientes</h3>
      <p>Controle interno: nome do cliente, emails e datas. Nada aqui altera links nem bloqueios.</p>
      <div class="nfl-tabs nfl-client-tabs" role="tablist" aria-label="Área de clientes"></div>

      <div id="nfl-clients-list-pane">
        <label for="nfl-clients-search">Pesquisar cliente, email ou nome</label>
        <input id="nfl-clients-search" type="search" placeholder="Digite parte do nome ou do email…" autocomplete="off">
        <div id="nfl-clients-status" role="status" aria-live="polite"></div>
        <div id="nfl-clients-summary" style="margin:8px 0 12px;color:#9ca3af;font-size:0.9rem"></div>
        <div class="nfl-scroll">
          <table>
            <thead><tr><th>Cliente</th><th>Emails</th><th>Serviços</th><th>Vencimento mais próximo</th><th>Ações</th></tr></thead>
            <tbody id="nfl-clients-rows"></tbody>
          </table>
        </div>
      </div>

      <div id="nfl-clients-new-pane" hidden>
        <h4>Cadastrar cliente</h4>
        <form id="nfl-client-form">
          <label for="nfl-client-form-name" style="width:100%">Nome do cliente</label>
          <input id="nfl-client-form-name" type="text" maxlength="80" placeholder="Ex.: João Silva" required autocomplete="off">
          <label for="nfl-client-form-service" style="width:100%">Serviço dos emails</label>
          <select id="nfl-client-form-service" style="box-sizing:border-box;padding:12px;background:#101522;color:#fff;border:1px solid #47536d;border-radius:9px;min-width:220px">
            <option value="netflix" selected>Netflix</option>
            <option value="disney">Disney+</option>
          </select>
          <label for="nfl-client-form-emails" style="width:100%">Emails (um por linha)</label>
          <textarea id="nfl-client-form-emails" rows="6" maxlength="60000" placeholder="cliente1@exemplo.com&#10;cliente2@exemplo.com" required></textarea>
          <div style="display:flex;gap:12px;flex-wrap:wrap;width:100%">
            <div style="flex:1;min-width:180px">
              <label for="nfl-client-form-start">Início (opcional)</label>
              <input id="nfl-client-form-start" type="date">
            </div>
            <div style="flex:1;min-width:180px">
              <label for="nfl-client-form-due">Vencimento (opcional)</label>
              <input id="nfl-client-form-due" type="date">
            </div>
          </div>
          <label for="nfl-client-form-notes" style="width:100%">Observações (opcional)</label>
          <input id="nfl-client-form-notes" type="text" maxlength="400" placeholder="Ex.: pagou até dia 10">
          <button type="submit" id="nfl-client-form-button">Cadastrar cliente</button>
        </form>
      </div>

      <div id="nfl-clients-replace-pane" hidden>
        <h4>Substituir email</h4>
        <p>Troca o email antigo pelo novo no cadastro <strong>e no link de acesso</strong> — o cliente continua com o mesmo link, token e validade.</p>
        <form id="nfl-replace-form">
          <label for="nfl-replace-client" style="width:100%">Cliente</label>
          <select id="nfl-replace-client" style="box-sizing:border-box;padding:12px;background:#101522;color:#fff;border:1px solid #47536d;border-radius:9px;min-width:260px">
            <option value="">— escolha o cliente —</option>
          </select>
          <label for="nfl-replace-old" style="width:100%">Email antigo</label>
          <input id="nfl-replace-old" type="email" maxlength="254" placeholder="antigo@exemplo.com" required autocomplete="off">
          <label for="nfl-replace-new" style="width:100%">Email novo</label>
          <input id="nfl-replace-new" type="email" maxlength="254" placeholder="novo@exemplo.com" required autocomplete="off">
          <button type="submit" id="nfl-replace-button">Substituir email</button>
        </form>
        <h4 style="margin-top:28px">Histórico de substituições</h4>
        <div class="nfl-scroll">
          <table>
            <thead><tr><th>Data</th><th>Cliente</th><th>Email antigo</th><th>Email novo</th></tr></thead>
            <tbody id="nfl-replacements-rows"></tbody>
          </table>
        </div>
      </div>
    </div>`;

  const main = document.querySelector('.main');
  if (!main) return;
  main.append(section);

  const welcome = document.createElement('p');
  welcome.textContent = 'Acesso: ' + identity.username + (identity.principal ? ' — administrador principal' : ' — somente seus emails');
  section.prepend(welcome);
  if (!identity.principal) {
    const logout = document.createElement('button');
    logout.type = 'button'; logout.className = 'nfl-secondary'; logout.textContent = 'Sair deste acesso';
    logout.onclick = async () => { await fetch('/api/netflix-admin/logout', { method: 'POST' }); location.replace('/netflix-admin/login'); };
    section.prepend(logout);
  }

  const el = id => section.querySelector('#' + id);
  const message = text => { el('nfl-admin-status').textContent = text; };
  const tabBar = section.querySelector('.nfl-tabs:not(.nfl-status-tabs)');
  const statusBar = section.querySelector('.nfl-status-tabs');
  let items = [];
  let generatedItems = [];
  let currentStatus = 'active';

  // Validade: 1 a 30 dias.
  const daysSelect = el('nfl-days');
  for (let d = 1; d <= 30; d += 1) {
    const option = document.createElement('option');
    option.value = String(d);
    option.textContent = d === 1 ? '1 dia' : d + ' dias';
    daysSelect.append(option);
  }

  const STATUSES = [
    { key: 'active', label: '✅ Ativos' },
    { key: 'expired', label: '⏰ Expirados' }
  ];
  const statusButtons = STATUSES.map(cfg => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.status = cfg.key;
    button.textContent = cfg.label;
    button.onclick = () => { if (currentStatus !== cfg.key) switchStatus(cfg.key); };
    statusBar.append(button);
    return button;
  });

  const tabButtons = SERVICES.map(cfg => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.service = cfg.key;
    button.textContent = cfg.icon + ' ' + cfg.name;
    button.onclick = () => { if (currentService !== cfg.key) switchService(cfg.key); };
    tabBar.append(button);
    return button;
  });

  function paintStatus() {
    statusButtons.forEach(button => {
      const active = button.dataset.status === currentStatus;
      button.classList.toggle('nfl-tab-active', active);
      button.setAttribute('aria-selected', String(active));
    });
  }

  function paintTabs() {
    tabButtons.forEach(button => {
      const active = button.dataset.service === currentService;
      button.classList.toggle('nfl-tab-active', active);
      button.setAttribute('aria-selected', String(active));
      const cfg = byKey[button.dataset.service];
      button.style.borderColor = active ? cfg.color : '';
      button.style.color = active ? cfg.color : '';
    });
    const blocked = currentService === 'blocked';
    const clients = currentService === 'clients';
    el('nfl-links-wrap').hidden = blocked || clients;
    const blockedWrap = el('nfl-blocked-wrap');
    if (blockedWrap) blockedWrap.hidden = !blocked;
    const clientsWrap = el('nfl-clients-wrap');
    if (clientsWrap) clientsWrap.hidden = !clients;
    if (blocked || clients) return;
    const cfg = byKey[currentService];
    el('nfl-create-button').textContent = 'Gerar links ' + cfg.name + ' para os emails';
    el('nfl-add-help').textContent = 'Até 200 emails por vez. Use um por linha ou separe por vírgula ou ponto e vírgula. Emails já cadastrados mantêm seu link atual. Os links gerados aqui são ' + cfg.hint + '.';
  }

  async function api(path = '', body) {
    let url = '/api/admin/netflix-links' + path;
    if (body) {
      // POST
    } else {
      url += '?service=' + encodeURIComponent(currentService)
           + '&status=' + encodeURIComponent(currentStatus);
    }
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(Object.assign({ service: currentService }, body)) : undefined
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || 'Não foi possível concluir.');
    return data;
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); message('Copiado.'); }
    catch {
      el('nfl-generated').hidden = false;
      el('nfl-generated-url').value = text;
      el('nfl-generated-url').select();
      message('Selecione e copie o texto no campo acima.');
    }
  }

  function showLinks(generated) {
    generatedItems = generated.slice();
    el('nfl-generated').hidden = generatedItems.length === 0;
    el('nfl-generated-url').value = generatedItems.map(item => item.email + '\n' + item.url).join('\n\n');
  }

  function render() {
    const query = el('nfl-search').value.trim().toLowerCase();
    const rows = el('nfl-rows');
    rows.replaceChildren();
    const visible = items.filter(item =>
      item.email.includes(query) ||
      String(item.client_name || '').toLowerCase().includes(query));
    if (!visible.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 7;
      td.textContent = currentStatus === 'expired'
        ? 'Nenhum link expirado.'
        : 'Nenhum email encontrado.';
      tr.append(td);
      rows.append(tr);
    }
    visible.forEach(item => {
      const tr = document.createElement('tr');

      const nameCell = document.createElement('td');
      nameCell.textContent = item.client_name || '—';
      tr.append(nameCell);

      const emailCell = document.createElement('td');
      emailCell.textContent = item.email;
      tr.append(emailCell);

      // Situação: vencido, dias restantes ou sem prazo.
      const statusCell = document.createElement('td');
      if (item.expired) {
        statusCell.textContent = '⏰ Expirado' + (item.expires_label ? ' em ' + item.expires_label : '');
        statusCell.style.color = '#f87171';
      } else if (item.expires_at) {
        const dias = item.days_left;
        statusCell.textContent = '✅ ' + (dias === 1 ? '1 dia restante' : dias + ' dias restantes')
          + (item.expires_label ? ' · até ' + item.expires_label : '');
        statusCell.style.color = dias !== null && dias <= 3 ? '#fbbf24' : '#4ade80';
      } else {
        statusCell.textContent = '♾ Sem prazo';
        statusCell.style.color = '#9ca3af';
      }
      tr.append(statusCell);

      [new Date(item.created_at * 1000).toLocaleString('pt-BR'),
       new Date(item.updated_at * 1000).toLocaleString('pt-BR'),
       item.manager || identity.username].forEach(text => {
        const td = document.createElement('td');
        td.textContent = text;
        tr.append(td);
      });
      const actions = document.createElement('td');
      const copyButton = document.createElement('button');
      copyButton.type = 'button';
      copyButton.textContent = 'Copiar link';
      copyButton.onclick = () => copy(item.url);
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'nfl-secondary';
      reset.textContent = 'Redefinir link';
      reset.onclick = async () => {
        if (!confirm('Redefinir o link de ' + item.email + '? O link anterior deixará de funcionar.')) return;
        reset.disabled = true;
        try {
          const data = await api('/reset', { email: item.email });
          showLinks([data.item]);
          await load();
          message('Link redefinido. Envie o novo link ao cliente.');
        } catch (error) { message(error.message); } finally { reset.disabled = false; }
      };

      // Renovar: devolve validade a um link expirado (ou muda o prazo), sem trocar o token.
      const renew = document.createElement('button');
      renew.type = 'button';
      renew.className = 'nfl-secondary';
      renew.textContent = item.expired ? 'Renovar prazo' : 'Mudar prazo';
      renew.onclick = async () => {
        const answer = prompt('Nova validade em dias (1 a 30) para ' + item.email + ':', '30');
        if (answer === null) return;
        const days = parseInt(answer, 10);
        if (!Number.isInteger(days) || days < 1 || days > 30) {
          message('Informe um número de 1 a 30 dias.');
          return;
        }
        renew.disabled = true;
        try {
          const data = await api('/update', { email: item.email, days: days });
          message('Prazo atualizado: ' + days + (days === 1 ? ' dia' : ' dias') + '. O link do cliente continua o mesmo.');
          await load();
        } catch (error) { message(error.message); } finally { renew.disabled = false; }
      };

      // Editar nome do cliente.
      const rename = document.createElement('button');
      rename.type = 'button';
      rename.className = 'nfl-secondary';
      rename.textContent = 'Editar nome';
      rename.onclick = async () => {
        const answer = prompt('Nome do cliente para ' + item.email + ':', item.client_name || '');
        if (answer === null) return;
        rename.disabled = true;
        try {
          await api('/update', { email: item.email, client_name: answer.trim() });
          message('Nome do cliente atualizado.');
          await load();
        } catch (error) { message(error.message); } finally { rename.disabled = false; }
      };

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'nfl-danger';
      remove.textContent = 'Excluir email e link';
      remove.onclick = async () => {
        if (!confirm('Excluir o email ' + item.email + ' e seu link? O acesso por esse link será bloqueado. Essa ação não apaga a caixa de email.')) return;
        remove.disabled = true; reset.disabled = true; copyButton.disabled = true;
        try {
          const data = await api('/delete', { email: item.email });
          items = items.filter(existing => existing.email !== item.email);
          showLinks(generatedItems.filter(existing => existing.email !== item.email));
          render();
          message(data.message);
        } catch (error) {
          message(error.message);
          remove.disabled = false; reset.disabled = false; copyButton.disabled = false;
        }
      };
      actions.append(copyButton, renew, rename, reset, remove);
      tr.append(actions);
      rows.append(tr);
    });
  }

  async function load() {
    const data = await api();
    items = data.items;
    render();
  }

  // ---------- Emails bloqueados (somente administrador principal) ----------
  let blockedItems = [];

  async function blockedApi(path = '', body) {
    const response = await fetch('/api/admin/blocked-emails' + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || 'Não foi possível concluir.');
    return data;
  }

  function renderBlocked() {
    const rows = el('nfl-blocked-rows');
    if (!rows) return;
    const searchEl = el('nfl-blocked-search');
    const query = (searchEl ? searchEl.value : '').trim().toLowerCase();
    const visible = query
      ? blockedItems.filter(item =>
          item.email.includes(query) ||
          String(item.previous_client_name || '').toLowerCase().includes(query))
      : blockedItems;
    const verdict = el('nfl-blocked-verdict');
    if (verdict) {
      verdict.replaceChildren();
      verdict.style.fontWeight = '700';
      verdict.style.margin = '12px 0';
      if (!query) {
        verdict.textContent = blockedItems.length
          ? blockedItems.length + ' email(s) na lista de bloqueio.'
          : 'A lista de bloqueio está vazia.';
        verdict.style.color = '#ffe0a3';
      } else if (blockedItems.some(item => item.email === query)) {
        const exact = [];
        blockedItems.forEach(item => {
          if (item.email === query) exact.push(item.services_label || 'Netflix e Disney+');
        });
        verdict.textContent = '🚫 SIM — ' + query + ' está bloqueado (' + exact.join(', ') + ').';
        verdict.style.color = '#f87171';
      } else if (visible.length) {
        verdict.textContent = 'Parecido na lista (' + visible.length + '): ' +
          visible.map(item => item.email).slice(0, 5).join(', ') +
          (visible.length > 5 ? '…' : '') + ' — não é o email exato pesquisado.';
        verdict.style.color = '#fbbf24';
      } else {
        verdict.textContent = '✅ NÃO — ' + query + ' não está na lista de bloqueio.';
        verdict.style.color = '#4ade80';
      }
    }
    rows.replaceChildren();
    if (!blockedItems.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.textContent = 'Nenhum email bloqueado.';
      tr.append(td);
      rows.append(tr);
      return;
    }
    if (!visible.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.textContent = 'Nenhum email bloqueado corresponde a "' + query + '".';
      tr.append(td);
      rows.append(tr);
      return;
    }
    visible.forEach(item => {
      const tr = document.createElement('tr');

      const emailCell = document.createElement('td');
      emailCell.textContent = item.email;
      tr.append(emailCell);

      const dateCell = document.createElement('td');
      dateCell.textContent = item.added_at_label || '—';
      tr.append(dateCell);

      const scopeCell = document.createElement('td');
      scopeCell.textContent = item.services_label || 'Netflix e Disney+';
      scopeCell.style.fontWeight = '700';
      scopeCell.style.color = item.all_services ? '#f87171' : '#fbbf24';
      tr.append(scopeCell);

      const clientCell = document.createElement('td');
      clientCell.textContent = item.previous_client_name || '—';
      tr.append(clientCell);

      const servicesCell = document.createElement('td');
      servicesCell.textContent = (item.previous_services || []).length
        ? item.previous_services.join(', ')
        : '—';
      tr.append(servicesCell);

      const actions = document.createElement('td');
      const unblock = document.createElement('button');
      unblock.type = 'button';
      unblock.className = 'nfl-secondary';
      unblock.textContent = 'Desbloquear';
      unblock.onclick = async () => {
        if (!confirm('Desbloquear ' + item.email + '?\n\nO email volta a poder ser vinculado, '
                     + 'mas o link antigo NÃO volta. O cliente só terá acesso de novo quando '
                     + 'você vincular o email outra vez (gerando um link novo).')) return;
        unblock.disabled = true;
        try {
          const data = await blockedApi('/delete', { emails: [item.email] });
          await loadBlocked();
          message(data.message || 'Email desbloqueado.');
        } catch (error) { message(error.message); } finally { unblock.disabled = false; }
      };

      // Liberar só um serviço, mantendo o outro bloqueado.
      const otherService = (item.services || []).length === 1
        ? (item.services[0] === 'netflix' ? 'disney' : 'netflix')
        : null;
      if (otherService) {
        const narrow = document.createElement('button');
        narrow.type = 'button';
        narrow.className = 'nfl-secondary';
        narrow.textContent = 'Liberar ' + byKey[item.services[0]].name;
        narrow.onclick = async () => {
          if (!confirm('Liberar somente ' + byKey[item.services[0]].name + ' para ' + item.email +
                       '? O bloqueio continua em ' + byKey[otherService].name + '.')) return;
          narrow.disabled = true;
          try {
            const data = await blockedApi('/scope', {
              email: item.email, services: item.services.filter(s => s !== item.services[0])
            });
            await loadBlocked();
            message(data.message || 'Serviço liberado.');
          } catch (error) { message(error.message); } finally { narrow.disabled = false; }
        };
        actions.append(narrow);
      }

      actions.append(unblock);
      tr.append(actions);
      rows.append(tr);
    });
  }

  async function loadBlocked() {
    const data = await blockedApi();
    blockedItems = data.items || [];
    renderBlocked();
  }

  // ------------------- Clientes (controle interno) -------------------
  let clientItems = [];
  let currentClientTab = 'list';
  const CLIENT_TABS = [
    { key: 'list', label: '📋 Lista de clientes' },
    { key: 'new', label: '➕ Cadastrar cliente' },
    { key: 'replace', label: '🔄 Substituir email' }
  ];
  const clientTabBar = section.querySelector('.nfl-client-tabs');
  const clientTabButtons = CLIENT_TABS.map(cfg => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.clientTab = cfg.key;
    button.textContent = cfg.label;
    button.onclick = () => { if (currentClientTab !== cfg.key) switchClientTab(cfg.key); };
    if (clientTabBar) clientTabBar.append(button);
    return button;
  });

  function paintClientTabs() {
    clientTabButtons.forEach(button => {
      const active = button.dataset.clientTab === currentClientTab;
      button.classList.toggle('nfl-tab-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    const panes = {
      list: 'nfl-clients-list-pane',
      new: 'nfl-clients-new-pane',
      replace: 'nfl-clients-replace-pane'
    };
    Object.keys(panes).forEach(key => {
      const pane = el(panes[key]);
      if (pane) pane.hidden = key !== currentClientTab;
    });
  }

  async function switchClientTab(tab) {
    currentClientTab = tab;
    paintClientTabs();
    clientMessage('');
    if (tab === 'replace') {
      try { await loadReplacements(); } catch (error) { clientMessage(error.message); }
    }
  }

  async function clientsApi(path = '', body) {
    const response = await fetch('/api/admin/clients' + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || 'Não foi possível concluir.');
    return data;
  }

  const clientMessage = text => {
    const target = el('nfl-clients-status');
    if (target) target.textContent = text;
  };

  function nextDue(client) {
    let best = null;
    (client.emails || []).forEach(item => {
      if (!item.due_raw) return;
      if (!best || item.due_raw < best.due_raw) best = item;
    });
    return best;
  }

  // Quantos emails de cada serviço o cliente tem.
  function serviceCounts(client) {
    const counts = { netflix: 0, disney: 0, outros: 0 };
    (client.emails || []).forEach(item => {
      const key = String(item.service || '').toLowerCase();
      if (key === 'netflix') counts.netflix += 1;
      else if (key === 'disney') counts.disney += 1;
      else counts.outros += 1;
    });
    return counts;
  }

  function countsLabel(counts) {
    const parts = [];
    if (counts.netflix) parts.push('Netflix: ' + counts.netflix);
    if (counts.disney) parts.push('Disney+: ' + counts.disney);
    if (counts.outros) parts.push('Outros: ' + counts.outros);
    return parts.join(' · ');
  }

  // Desenha as contagens como etiquetas coloridas na célula.
  function paintServiceBadges(cell, counts) {
    cell.replaceChildren();
    const total = counts.netflix + counts.disney + counts.outros;
    if (!total) { cell.textContent = '—'; cell.style.color = '#9ca3af'; return; }
    [['netflix', 'Netflix', '#e24b68', counts.netflix],
     ['disney', 'Disney+', '#3b8ff0', counts.disney]].forEach(row => {
      const [key, name, color, qty] = row;
      if (!qty) return;
      const badge = document.createElement('span');
      badge.style.cssText = 'display:inline-block;margin:2px 6px 2px 0;padding:4px 10px;'
        + 'border-radius:999px;font-size:0.85rem;font-weight:700;white-space:nowrap;'
        + 'border:1px solid ' + color + ';color:' + color + ';background:' + color + '1a;';
      badge.textContent = name + ' ' + qty;
      badge.title = qty + (qty === 1 ? ' email ' : ' emails ') + name;
      cell.append(badge);
    });
    if (counts.outros) {
      const badge = document.createElement('span');
      badge.style.cssText = 'display:inline-block;margin:2px 6px 2px 0;padding:4px 10px;'
        + 'border-radius:999px;font-size:0.85rem;font-weight:700;border:1px solid #6b7280;'
        + 'color:#9ca3af;background:#6b72801a;';
      badge.textContent = 'Outros ' + counts.outros;
      cell.append(badge);
    }
  }

  // Clientes expandidos: os emails só aparecem quando o usuário clica.
  const expandedClients = new Set();

  function splitEmails(raw) {
    return String(raw || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
  }

  function renderClients() {
    const rows = el('nfl-clients-rows');
    if (!rows) return;
    const searchEl = el('nfl-clients-search');
    const query = (searchEl ? searchEl.value : '').trim().toLowerCase();
    const visible = query
      ? clientItems.filter(client =>
          String(client.name || '').toLowerCase().includes(query) ||
          (client.emails || []).some(item => item.email.includes(query)))
      : clientItems;
    const summary = el('nfl-clients-summary');
    if (summary) {
      const totalEmails = clientItems.reduce((acc, c) => acc + (c.emails || []).length, 0);
      const totals = { netflix: 0, disney: 0, outros: 0 };
      clientItems.forEach(client => {
        const counts = serviceCounts(client);
        totals.netflix += counts.netflix;
        totals.disney += counts.disney;
        totals.outros += counts.outros;
      });
      const totalsLabel = countsLabel(totals);
      summary.textContent = clientItems.length
        ? clientItems.length + (clientItems.length === 1 ? ' cliente · ' : ' clientes · ')
          + totalEmails + (totalEmails === 1 ? ' email no total' : ' emails no total')
          + (totalsLabel ? ' (' + totalsLabel + ')' : '')
          + (query ? ' · ' + visible.length + ' exibido(s)' : '')
          + ' · clique em "▼" para ver os emails'
        : '';
    }
    rows.replaceChildren();
    if (!clientItems.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.textContent = 'Nenhum cliente cadastrado ainda.';
      tr.append(td);
      rows.append(tr);
      return;
    }
    if (!visible.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.textContent = 'Nenhum cliente corresponde a "' + query + '".';
      tr.append(td);
      rows.append(tr);
      return;
    }
    visible.forEach(client => {
      const total = (client.emails || []).length;
      const open = expandedClients.has(client.id);
      const tr = document.createElement('tr');

      const nameCell = document.createElement('td');
      nameCell.textContent = client.name;
      nameCell.style.fontWeight = '700';
      tr.append(nameCell);

      // Coluna de emails: só a contagem. A lista abre ao clicar.
      const emailsCell = document.createElement('td');
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'nfl-secondary';
      if (!total) {
        toggle.textContent = '— nenhum';
        toggle.disabled = true;
      } else {
        toggle.textContent = (open ? '▲ ' : '▼ ') + total + (total === 1 ? ' email' : ' emails');
        toggle.title = open ? 'Recolher a lista de emails' : 'Ver os emails deste cliente';
        toggle.onclick = () => {
          if (open) expandedClients.delete(client.id); else expandedClients.add(client.id);
          renderClients();
        };
      }
      emailsCell.append(toggle);
      tr.append(emailsCell);

      const servicesCell = document.createElement('td');
      paintServiceBadges(servicesCell, serviceCounts(client));
      tr.append(servicesCell);

      const dueCell = document.createElement('td');
      const near = nextDue(client);
      if (near) {
        dueCell.textContent = near.due_at + (near.overdue ? ' (vencido)' : '');
        dueCell.style.color = near.overdue ? '#f87171' : '#4ade80';
      } else {
        dueCell.textContent = '—';
        dueCell.style.color = '#9ca3af';
      }
      tr.append(dueCell);

      const actions = document.createElement('td');
      const detail = document.createElement('button');
      detail.type = 'button';
      detail.className = 'nfl-secondary';
      detail.textContent = 'Ver / editar';
      detail.onclick = () => {
        if (open) expandedClients.delete(client.id); else expandedClients.add(client.id);
        renderClients();
      };
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'nfl-danger';
      remove.textContent = 'Remover';
      remove.onclick = async () => {
        if (!confirm('Remover o cliente ' + client.name + ' do cadastro?\n\n'
                     + 'Isso apaga só o cadastro de controle. Nenhum link ou bloqueio é alterado.')) return;
        remove.disabled = true;
        try {
          const data = await clientsApi('/delete', { id: client.id });
          expandedClients.delete(client.id);
          await loadClients();
          clientMessage(data.message || 'Cliente removido.');
        } catch (error) { clientMessage(error.message); } finally { remove.disabled = false; }
      };
      actions.append(detail, remove);
      tr.append(actions);

      rows.append(tr);
      if (open) rows.append(clientEmailsRow(client));
    });
  }

  // Painel de emails de um cliente: aberto só quando o usuário clica.
  function clientEmailsRow(client) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.style.cssText = 'background:#0d1320;padding:16px 18px;';
    tr.append(td);

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:12px';

    const title = document.createElement('strong');
    title.textContent = '👤 ' + client.name;

    const sub = document.createElement('span');
    sub.style.cssText = 'color:#9ca3af;font-size:0.9rem';
    const total = (client.emails || []).length;
    const split = countsLabel(serviceCounts(client));
    sub.textContent = total + (total === 1 ? ' email' : ' emails')
      + (split ? ' (' + split + ')' : '')
      + (client.notes ? ' · ' + client.notes : '');

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'nfl-secondary';
    addBtn.textContent = '➕ Adicionar emails';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'nfl-secondary';
    closeBtn.textContent = 'Fechar';
    closeBtn.onclick = () => { expandedClients.delete(client.id); renderClients(); };

    head.append(title, sub, addBtn, closeBtn);
    td.append(head);

    // Formulário para incluir mais emails neste cliente.
    const form = document.createElement('form');
    form.hidden = true;
    form.style.cssText = 'margin:0 0 14px;padding:14px;border:1px solid #2c3a54;border-radius:12px;background:#101827';

    const formTitle = document.createElement('div');
    formTitle.textContent = 'Adicionar emails a ' + client.name;
    formTitle.style.cssText = 'font-weight:700;margin-bottom:10px';

    const area = document.createElement('textarea');
    area.rows = 4;
    area.maxLength = 60000;
    area.required = true;
    area.placeholder = 'Cole a lista, um email por linha (ou separados por vírgula)';
    area.style.cssText = 'width:100%;box-sizing:border-box';

    const serviceSel = document.createElement('select');
    serviceSel.style.cssText = 'box-sizing:border-box;padding:10px;background:#101522;color:#fff;'
      + 'border:1px solid #47536d;border-radius:9px;min-width:200px;margin:10px 8px 0 0';
    [['netflix', 'Netflix'], ['disney', 'Disney+']].forEach(pair => {
      const option = document.createElement('option');
      option.value = pair[0];
      option.textContent = pair[1];
      serviceSel.append(option);
    });

    const startInput = document.createElement('input');
    startInput.type = 'date';
    startInput.title = 'Início (opcional)';
    startInput.style.margin = '10px 8px 0 0';

    const dueInput = document.createElement('input');
    dueInput.type = 'date';
    dueInput.title = 'Vencimento (opcional)';
    dueInput.style.margin = '10px 8px 0 0';

    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.textContent = 'Adicionar emails';

    const formMsg = document.createElement('div');
    formMsg.style.cssText = 'margin-top:8px;color:#9ca3af;font-size:0.9rem';

    form.append(formTitle, area, serviceSel, startInput, dueInput, submit, formMsg);
    form.onsubmit = async event => {
      event.preventDefault();
      const emails = splitEmails(area.value);
      if (!emails.length) { formMsg.textContent = 'Informe ao menos um email.'; return; }
      submit.disabled = true;
      formMsg.textContent = 'Adicionando…';
      try {
        const data = await clientsApi('/emails/add', {
          id: client.id,
          service: serviceSel.value,
          emails: emails.map(email => ({
            email,
            service: serviceSel.value,
            started_at: startInput.value,
            due_at: dueInput.value
          }))
        });
        area.value = '';
        startInput.value = '';
        dueInput.value = '';
        formMsg.textContent = '';
        await loadClients();
        clientMessage((data.added || 0) + ' email(s) adicionado(s) a ' + client.name
          + (data.invalid_emails && data.invalid_emails.length
            ? '. Inválidos: ' + data.invalid_emails.join(', ') : '') + '.');
      } catch (error) { formMsg.textContent = error.message; } finally { submit.disabled = false; }
    };

    addBtn.onclick = () => {
      form.hidden = !form.hidden;
      if (!form.hidden) area.focus();
    };
    td.append(form);

    // Filtro interno: com 200+ emails é o que torna a lista utilizável.
    const filter = document.createElement('input');
    filter.type = 'search';
    filter.placeholder = 'Filtrar os emails deste cliente…';
    filter.autocomplete = 'off';
    filter.style.cssText = 'width:100%;box-sizing:border-box;margin-bottom:10px';
    td.append(filter);

    const listWrap = document.createElement('div');
    listWrap.className = 'nfl-scroll';
    listWrap.style.maxHeight = '340px';
    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th>Email</th><th>Serviço</th><th>Início</th>'
      + '<th>Vencimento</th><th>Ações</th></tr></thead>';
    const tbody = document.createElement('tbody');
    table.append(tbody);
    listWrap.append(table);
    td.append(listWrap);

    const counter = document.createElement('div');
    counter.style.cssText = 'margin-top:8px;color:#9ca3af;font-size:0.85rem';
    td.append(counter);

    function emptyRow(text) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 5;
      cell.textContent = text;
      row.append(cell);
      return row;
    }

    function buildRow(item) {
      const row = document.createElement('tr');

      const emailTd = document.createElement('td');
      emailTd.textContent = item.email;
      emailTd.style.fontFamily = 'ui-monospace,monospace';
      row.append(emailTd);

      const serviceTd = document.createElement('td');
      serviceTd.textContent = item.service_name;
      row.append(serviceTd);

      const startTd = document.createElement('td');
      startTd.textContent = item.started_at || '—';
      row.append(startTd);

      const dueTd = document.createElement('td');
      dueTd.textContent = item.due_at || '—';
      if (item.due_at) dueTd.style.color = item.overdue ? '#f87171' : '#4ade80';
      row.append(dueTd);

      const actTd = document.createElement('td');

      const datesBtn = document.createElement('button');
      datesBtn.type = 'button';
      datesBtn.className = 'nfl-secondary';
      datesBtn.textContent = 'Datas';
      datesBtn.onclick = async () => {
        const started = prompt('Data de início (AAAA-MM-DD), vazio para limpar:', item.started_raw || '');
        if (started === null) return;
        const due = prompt('Data de vencimento (AAAA-MM-DD), vazio para limpar:', item.due_raw || '');
        if (due === null) return;
        datesBtn.disabled = true;
        try {
          await clientsApi('/emails/update', { id: item.id, started_at: started, due_at: due });
          await loadClients();
          clientMessage('Datas atualizadas para ' + item.email + '.');
        } catch (error) { clientMessage(error.message); } finally { datesBtn.disabled = false; }
      };

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'nfl-danger';
      removeBtn.textContent = 'Remover';
      removeBtn.onclick = async () => {
        if (!confirm('Remover ' + item.email + ' do cadastro deste cliente?')) return;
        removeBtn.disabled = true;
        try {
          await clientsApi('/emails/delete', { id: item.id });
          await loadClients();
          clientMessage('Email removido do cadastro.');
        } catch (error) { clientMessage(error.message); } finally { removeBtn.disabled = false; }
      };

      actTd.append(datesBtn, removeBtn);
      row.append(actTd);
      return row;
    }

    function paintEmails() {
      const q = filter.value.trim().toLowerCase();
      const all = (clientItems.find(c => c.id === client.id) || client).emails || [];
      const shown = q ? all.filter(item => item.email.includes(q)) : all;
      tbody.replaceChildren();
      if (!all.length) {
        tbody.append(emptyRow('Nenhum email cadastrado para este cliente. Use "Adicionar emails".'));
      } else if (!shown.length) {
        tbody.append(emptyRow('Nenhum email corresponde a "' + q + '".'));
      } else {
        shown.forEach(item => tbody.append(buildRow(item)));
      }
      const splitAll = countsLabel(serviceCounts({ emails: all }));
      counter.textContent = (q
        ? shown.length + ' de ' + all.length + ' email(s)'
        : all.length + ' email(s) no total')
        + (splitAll ? ' (' + splitAll + ')' : '');
      listWrap.hidden = !all.length;
    }

    filter.addEventListener('input', paintEmails);
    paintEmails();
    return tr;
  }

  async function loadClients() {
    const data = await clientsApi();
    clientItems = data.items || [];
    renderClients();
    const select = el('nfl-replace-client');
    if (select) {
      const chosen = select.value;
      select.replaceChildren();
      const blank = document.createElement('option');
      blank.value = '';
      blank.textContent = '— escolha o cliente —';
      select.append(blank);
      clientItems.forEach(client => {
        const option = document.createElement('option');
        option.value = client.id;
        option.textContent = client.name;
        select.append(option);
      });
      select.value = chosen;
    }
  }

  async function loadReplacements() {
    const rows = el('nfl-replacements-rows');
    if (!rows) return;
    try {
      const data = await clientsApi('/replacements');
      rows.replaceChildren();
      if (!(data.items || []).length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 4;
        td.textContent = 'Nenhuma substituição registrada.';
        tr.append(td);
        rows.append(tr);
        return;
      }
      data.items.forEach(item => {
        const tr = document.createElement('tr');
        [item.replaced_at_time, item.client_name, item.old_email, item.new_email].forEach(text => {
          const td = document.createElement('td');
          td.textContent = text || '—';
          tr.append(td);
        });
        rows.append(tr);
      });
    } catch (error) {
      clientMessage(error.message);
    }
  }

  async function switchStatus(status) {
    currentStatus = status;
    paintStatus();
    el('nfl-search').value = '';
    message('Carregando links ' + (status === 'expired' ? 'expirados' : 'ativos') + '…');
    try { await load(); message(''); } catch (error) { items = []; render(); message(error.message); }
  }

  async function switchService(service) {
    currentService = service;
    const params = new URLSearchParams(location.search);
    if (service === 'blocked') {
      params.delete('service');
      params.set('tab', 'blocked');
    } else if (service === 'clients') {
      params.delete('service');
      params.set('tab', 'clients');
    } else {
      params.delete('tab');
      params.set('service', service);
    }
    history.replaceState(null, '', location.pathname + '?' + params.toString());
    paintTabs();
    el('nfl-search').value = '';
    showLinks([]);
    if (service === 'blocked') {
      message('Carregando emails bloqueados…');
      try { await loadBlocked(); message(''); } catch (error) { blockedItems = []; renderBlocked(); message(error.message); }
      return;
    }
    if (service === 'clients') {
      paintClientTabs();
      clientMessage('Carregando clientes…');
      try {
        await loadClients();
        await loadReplacements();
        clientMessage('');
      } catch (error) { clientItems = []; renderClients(); clientMessage(error.message); }
      return;
    }
    message('Carregando ' + byKey[service].name + '…');
    try { await load(); message(''); } catch (error) { items = []; render(); message(error.message); }
  }

  el('nfl-search').addEventListener('input', render);
  el('nfl-refresh').onclick = async () => {
    try { await load(); message('Lista atualizada.'); } catch (error) { message(error.message); }
  };
  el('nfl-generated-copy').onclick = () => copy(el('nfl-generated-url').value);
  el('nfl-create').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    const serviceName = byKey[currentService].name;
    const daysValue = el('nfl-days').value;
    const clientName = el('nfl-client-name').value.trim();
    const payload = { emails: el('nfl-add-email').value };
    if (daysValue) payload.days = parseInt(daysValue, 10);
    if (clientName) payload.client_name = clientName;
    try {
      const data = await api('', payload);
      showLinks(data.items);
      el('nfl-add-email').value = '';
      el('nfl-client-name').value = '';
      el('nfl-days').value = '';
      await load();
      const notes = [data.created + ' link(s) ' + serviceName + ' novo(s)', data.existing + ' já cadastrado(s) mantido(s)'];
      if (data.duplicates) notes.push(data.duplicates + ' repetido(s) ignorado(s)');
      if (data.invalid_emails.length) notes.push('Inválidos não adicionados: ' + data.invalid_emails.join(', '));
      if (data.conflict_emails && data.conflict_emails.length) notes.push('Já pertencem a outro acesso e não foram adicionados: ' + data.conflict_emails.join(', '));
      if (daysValue) notes.push('validade de ' + daysValue + (daysValue === '1' ? ' dia' : ' dias'));
      message(notes.join(' · ') + '. Copie os links e envie cada um ao respectivo cliente.');
    } catch (error) { message(error.message); } finally { button.disabled = false; }
  });

  const blockedForm = el('nfl-blocked-form');
  if (blockedForm) {
    blockedForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = el('nfl-blocked-button');
      const raw = el('nfl-blocked-emails').value.trim();
      if (!raw) { message('Informe ao menos um email.'); return; }
      const scopeValue = el('nfl-blocked-service').value;
      const scopeServices = scopeValue === 'all' ? ['netflix', 'disney'] : [scopeValue];
      const scopeLabel = scopeValue === 'all' ? 'Netflix e Disney+'
        : (scopeValue === 'netflix' ? 'Netflix' : 'Disney+');
      if (!confirm('Bloquear estes emails em ' + scopeLabel +
                   '? Se algum estiver vinculado a um cliente nesse serviço, o vínculo será removido agora e o link deixará de funcionar.')) return;
      button.disabled = true;
      try {
        const data = await blockedApi('', { emails: raw, services: scopeServices });
        el('nfl-blocked-emails').value = '';
        await loadBlocked();
        const notes = ['bloqueio em ' + scopeLabel];
        if (data.added && data.added.length) notes.push(data.added.length + ' bloqueado(s)');
        if (data.already && data.already.length) notes.push(data.already.length + ' já estava(m) na lista');
        if (data.updated && data.updated.length) notes.push(data.updated.length + ' bloqueio(s) ampliado(s)');
        if (data.unlinked && data.unlinked.length) {
          notes.push(data.unlinked.length + ' cliente(s) desvinculado(s): ' +
            data.unlinked.map(u => u.email + (u.client_name ? ' (' + u.client_name + ')' : '')).join(', '));
        }
        if (data.invalid_emails && data.invalid_emails.length) notes.push('Inválidos: ' + data.invalid_emails.join(', '));
        message(notes.length ? notes.join(' · ') + '.' : 'Nenhuma alteração.');
      } catch (error) { message(error.message); } finally { button.disabled = false; }
    });
  }
  // Pesquisa dentro da lista de bloqueio: filtra e diz se o email está ou não.
  const blockedSearch = el('nfl-blocked-search');
  if (blockedSearch) {
    blockedSearch.addEventListener('input', renderBlocked);
    blockedSearch.addEventListener('keydown', event => {
      if (event.key === 'Escape') { blockedSearch.value = ''; renderBlocked(); }
    });
  }
  const blockedRefresh = el('nfl-blocked-refresh');
  if (blockedRefresh) {
    blockedRefresh.onclick = async () => {
      try { await loadBlocked(); message('Lista de bloqueados atualizada.'); } catch (error) { message(error.message); }
    };
  }
  const blockedClear = el('nfl-blocked-clear');
  if (blockedClear) {
    blockedClear.onclick = async () => {
      if (!blockedItems.length) { message('A lista de bloqueio já está vazia.'); return; }
      const answer = prompt(
        'Apagar TODOS os ' + blockedItems.length + ' email(s) da lista de bloqueio?\n\n' +
        'Digite APAGAR para confirmar.\n\n' +
        'Os links removidos NÃO voltam. Depois de apagar, cada cliente só terá acesso de novo '
        + 'quando você vincular o email outra vez (link novo).');
      if (answer === null) return;
      if (answer.trim().toUpperCase() !== 'APAGAR') { message('Cancelado — nada foi apagado.'); return; }
      blockedClear.disabled = true;
      try {
        const data = await blockedApi('/clear', {});
        await loadBlocked();
        message(data.message || 'Lista de bloqueio apagada.');
      } catch (error) { message(error.message); } finally { blockedClear.disabled = false; }
    };
  }

  // ------------------- Clientes: formulários e busca -------------------
  const clientSearch = el('nfl-clients-search');
  if (clientSearch) {
    clientSearch.addEventListener('input', renderClients);
    clientSearch.addEventListener('keydown', event => {
      if (event.key === 'Escape') { clientSearch.value = ''; renderClients(); }
    });
  }

  const clientForm = el('nfl-client-form');
  if (clientForm) {
    clientForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = el('nfl-client-form-button');
      const name = el('nfl-client-form-name').value.trim();
      const raw = el('nfl-client-form-emails').value.trim();
      if (!name) { clientMessage('Informe o nome do cliente.'); return; }
      if (!raw) { clientMessage('Informe ao menos um email.'); return; }
      button.disabled = true;
      const service = el('nfl-client-form-service').value;
      const started = el('nfl-client-form-start').value;
      const due = el('nfl-client-form-due').value;
      const emails = raw.split(/[\s,;]+/).filter(Boolean).map(email => ({
        email, service, started_at: started, due_at: due
      }));
      try {
        const data = await clientsApi('', {
          name,
          service,
          notes: el('nfl-client-form-notes').value.trim(),
          emails
        });
        el('nfl-client-form-name').value = '';
        el('nfl-client-form-emails').value = '';
        el('nfl-client-form-start').value = '';
        el('nfl-client-form-due').value = '';
        el('nfl-client-form-notes').value = '';
        await loadClients();
        const notes = [(data.added || 0) + ' email(s) cadastrado(s) para ' + name];
        if (data.invalid_emails && data.invalid_emails.length) {
          notes.push('Inválidos: ' + data.invalid_emails.join(', '));
        }
        switchClientTab('list');
        clientMessage(notes.join(' · ') + '.');
      } catch (error) { clientMessage(error.message); } finally { button.disabled = false; }
    });
  }

  const replaceClient = el('nfl-replace-client');
  if (replaceClient) {
    replaceClient.addEventListener('change', () => {
      const chosen = clientItems.find(client => client.id === replaceClient.value);
      const oldField = el('nfl-replace-old');
      if (!chosen || !oldField) return;
      const emails = (chosen.emails || []).map(item => item.email);
      if (emails.length === 1) oldField.value = emails[0];
    });
  }

  const replaceForm = el('nfl-replace-form');
  if (replaceForm) {
    replaceForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = el('nfl-replace-button');
      const oldEmail = el('nfl-replace-old').value.trim();
      const newEmail = el('nfl-replace-new').value.trim();
      if (!oldEmail || !newEmail) { clientMessage('Informe o email antigo e o novo.'); return; }
      button.disabled = true;
      try {
        const data = await clientsApi('/replace', {
          id: replaceClient ? replaceClient.value : '',
          old_email: oldEmail,
          new_email: newEmail
        });
        el('nfl-replace-old').value = '';
        el('nfl-replace-new').value = '';
        await loadClients();
        await loadReplacements();
        const notes = [data.message];
        if (data.skipped && data.skipped.length) {
          notes.push('Já existia cadastro no serviço: ' + data.skipped.join(', '));
        }
        clientMessage(notes.join(' '));
      } catch (error) { clientMessage(error.message); } finally { button.disabled = false; }
    });
  }

  paintTabs();
  paintStatus();
  paintClientTabs();
  if (currentService === 'blocked') {
    try { await loadBlocked(); } catch (error) { blockedItems = []; renderBlocked(); message(error.message); }
  } else if (currentService === 'clients') {
    try { await loadClients(); await loadReplacements(); } catch (error) { clientItems = []; renderClients(); clientMessage(error.message); }
  } else {
    try { await load(); } catch (error) { message(error.message); }
  }
})();
