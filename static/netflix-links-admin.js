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
  }
  byKey = Object.fromEntries(SERVICES.map(item => [item.key, item]));
  const initialParams = new URLSearchParams(location.search);
  currentService = initialParams.get('service');
  if (initialParams.get('tab') === 'blocked' && identity.principal) currentService = 'blocked';
  if (!byKey[currentService]) currentService = 'netflix';

  const back = document.getElementById('nfl-back-link');
  if (back && !identity.principal) {
    back.href = '/netflix-admin/login';
    back.textContent = 'Acesso exclusivo — Links de Acesso';
  }

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/static/netflix-links.css?v=14';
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
    el('nfl-links-wrap').hidden = blocked;
    const blockedWrap = el('nfl-blocked-wrap');
    if (blockedWrap) blockedWrap.hidden = !blocked;
    if (blocked) return;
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

  paintTabs();
  paintStatus();
  if (currentService === 'blocked') {
    try { await loadBlocked(); } catch (error) { blockedItems = []; renderBlocked(); message(error.message); }
  } else {
    try { await load(); } catch (error) { message(error.message); }
  }
})();
