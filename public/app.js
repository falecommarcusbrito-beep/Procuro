// Procuro — frontend (SPA sem build)
const app = document.getElementById('app');
const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
let currentUser = null;
let categories = { produto: [], servico: [] };
let filters = { type: '', q: '', uf: '', categoria: '', mostrar_atendidos: false, sort: 'recentes' };

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function brl(v) {
  if (v == null || v === '') return null;
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function waLink(num, text) {
  let n = String(num || '').replace(/\D/g, '');
  if (!n.startsWith('55')) n = '55' + n;
  return 'https://wa.me/' + n + (text ? '?text=' + encodeURIComponent(text) : '');
}
function dataBR(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('pt-BR');
}
function starsHtml(avg, count) {
  if (!avg) return '<span class="muted">Sem avaliações ainda</span>';
  const full = Math.round(avg);
  return `<span class="estrelas">${'★'.repeat(full)}${'☆'.repeat(5 - full)}</span> ${avg.toFixed(1)} (${count} avaliação${count === 1 ? '' : 'ões'})`;
}
async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'include', ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('Erro ' + res.status));
  return data;
}
async function apiForm(path, formData, method = 'POST') {
  const res = await fetch(path, { method, credentials: 'include', body: formData });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('Erro ' + res.status));
  return data;
}
async function refreshUser() {
  try { const d = await api('/api/auth/me'); currentUser = d.user; } catch { currentUser = null; }
  renderMenu();
}
function renderMenu() {
  const el = document.getElementById('menu-user');
  if (!el) return;
  if (currentUser) {
    el.innerHTML = `<a href="#/meus-pedidos">Meus pedidos <span id="sino"></span></a>
      <span class="muted">Olá, ${esc(currentUser.name.split(' ')[0])}</span>
      <button class="link-btn" id="btn-sair">Sair</button>`;
    document.getElementById('btn-sair').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.hash = '#/'; location.reload(); };
    loadBell();
  } else {
    el.innerHTML = `<a href="#/login">Entrar</a> <a href="#/cadastro">Criar conta</a>`;
  }
}
async function loadBell() {
  const sino = document.getElementById('sino');
  if (!sino || !currentUser) return;
  try {
    const d = await api('/api/me/notifications');
    sino.innerHTML = d.unread > 0
      ? `<span class="sino">🔔<span class="contador">${d.unread}</span></span>`
      : `<span class="sino">🔔</span>`;
  } catch { sino.innerHTML = ''; }
}
function fotoHtml(photos) {
  if (!photos || !photos.length) return '';
  return `<div class="fotos">${photos.map(p => `<img src="${esc(p)}" alt="Foto do pedido" loading="lazy">`).join('')}</div>`;
}
function pedidoCard(r) {
  const orc = brl(r.budget);
  return `<article class="pedido">
    <h3><a href="#/pedido/${r.id}">${esc(r.title)}</a></h3>
    <div class="tags">
      <span class="tag">${r.type === 'produto' ? 'Produto' : 'Serviço'}</span>
      <span class="tag">${esc(r.category)}</span>
      <span class="tag">${esc(r.city)} – ${esc(r.uf)}</span>
      ${orc ? `<span class="tag orcamento">Orçamento: ${orc}</span>` : ''}
      ${r.urgent ? '<span class="tag urgente">Preciso logo</span>' : ''}
      ${r.status === 'closed' ? '<span class="tag atendido">Atendido</span>' : ''}
    </div>
    <p>${esc(r.description)}</p>
    ${fotoHtml(r.photos)}
    <p class="muted small">${esc(r.name)} · ${r.responses_count} resposta(s) · ${dataBR(r.created_at)}</p>
    <div class="acoes">
      <a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="${waLink(r.whatsapp, `Olá! Vi seu pedido "${r.title}" no Procuro.`)}">Chamar no WhatsApp</a>
      <a class="btn btn-sm" href="#/pedido/${r.id}">Ver e responder</a>
      <button class="btn btn-sm" onclick="compartilhar(${r.id}, '${esc(r.title).replace(/'/g, "\\'")}')">Compartilhar</button>
      <button class="link-btn" onclick="denunciar('request', ${r.id})">Denunciar</button>
    </div>
  </article>`;
}
window.compartilhar = async (id, title) => {
  const url = location.origin + location.pathname + '#/pedido/' + id;
  const data = { title: 'Procuro — ' + title, text: 'Pedido no Procuro: ' + title, url };
  try {
    if (navigator.share) { await navigator.share(data); return; }
    throw new Error('sem share');
  } catch {
    try { await navigator.clipboard.writeText(url); alert('Link copiado: ' + url); }
    catch { prompt('Copie o link do pedido:', url); }
  }
};
window.denunciar = async (tipo, id) => {
  if (!confirm('Denunciar este conteúdo? Após 3 denúncias ele é escondido automaticamente para moderação.')) return;
  try { await api('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target_type: tipo, target_id: id }) }); alert('Denúncia registrada. Obrigado!'); }
  catch (e) { alert(e.message); }
};

// ---------- páginas ----------
async function viewHome() {
  const cats = filters.type ? categories[filters.type] : [];
  app.innerHTML = `
  <section id="pedidos">
    <h2>Pedidos de quem procura</h2>
    <div class="filtros">
      <div class="row3">
        <div><label>Buscar</label><input id="f-q" type="search" placeholder="O que você procura?" value="${esc(filters.q)}"></div>
        <div><label>Tipo</label><select id="f-type">
          <option value="">Tudo</option>
          <option value="produto" ${filters.type === 'produto' ? 'selected' : ''}>Produtos</option>
          <option value="servico" ${filters.type === 'servico' ? 'selected' : ''}>Serviços</option>
        </select></div>
        <div><label>UF</label><select id="f-uf"><option value="">Todos os estados</option>
          ${UFS.map(u => `<option ${filters.uf === u ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
      </div>
      <div class="row3">
        <div><label>Categoria</label><select id="f-cat"><option value="">Todas</option>
          ${cats.map(c => `<option ${filters.categoria === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div><label>Ordenar</label><select id="f-sort">
          <option value="recentes" ${filters.sort === 'recentes' ? 'selected' : ''}>Mais recentes</option>
          <option value="urgentes" ${filters.sort === 'urgentes' ? 'selected' : ''}>Urgentes primeiro</option>
          <option value="menor_orcamento" ${filters.sort === 'menor_orcamento' ? 'selected' : ''}>Menor orçamento</option>
          <option value="maior_orcamento" ${filters.sort === 'maior_orcamento' ? 'selected' : ''}>Maior orçamento</option>
        </select></div>
        <div><label class="checkbox"><input type="checkbox" id="f-atendidos" ${filters.mostrar_atendidos ? 'checked' : ''}> Mostrar pedidos já atendidos</label></div>
      </div>
      <button class="btn btn-primary" id="btn-filtrar" style="margin-top:12px">Buscar</button>
    </div>
    <div id="lista"><p class="muted">Carregando pedidos…</p></div>
  </section>

  <section class="secao">
    <h2>Como funciona</h2>
    <div class="passos">
      <div class="passo"><b>1</b><strong>Você posta o que procura</strong><br>Descreva o produto ou o serviço, a cidade e, se quiser, quanto pode pagar.</div>
      <div class="passo"><b>2</b><strong>Quem tem, responde</strong><br>Lojas e prestadores de serviço respondem com o preço e o contato.</div>
      <div class="passo"><b>3</b><strong>Você fecha no WhatsApp</strong><br>Combine direto com quem respondeu. O pagamento é feito fora do app, entre vocês.</div>
    </div>
  </section>

  <section class="secao">
    <h2>Para quem vende ou presta serviço</h2>
    <p>Em vez de esperar o cliente aparecer, você vê quem já está procurando exatamente o que você oferece. Responda com o preço, mostre sua reputação com as avaliações de quem já contratou e feche no WhatsApp. Não cobramos comissão nem taxa: o Procuro não fica com nada da venda.</p>
  </section>

  <section class="secao">
    <h2>Dicas de segurança</h2>
    <ul>
      <li>Negocie sempre pelo WhatsApp e desconfie de preços muito abaixo do mercado.</li>
      <li>Não pague nada adiantado sem conhecer quem está vendendo ou prestando o serviço.</li>
      <li>Prefira encontrar em local público e confira o produto antes de pagar.</li>
      <li>Use o botão Denunciar em pedidos ou respostas suspeitas — com 3 denúncias o conteúdo é escondido.</li>
    </ul>
    <p><a href="#/seguranca">Ver todas as dicas de segurança</a></p>
  </section>

  <section class="secao">
    <h2>Perguntas frequentes</h2>
    <details><summary>O Procuro cobra alguma taxa?</summary><p>Não. Publicar pedidos e responder é grátis, e não há pagamento dentro do app.</p></details>
    <details><summary>Como pago pelo que comprei ou contratei?</summary><p>Direto com quem vendeu ou prestou o serviço, pelo WhatsApp, fora do aplicativo.</p></details>
    <details><summary>Preciso criar conta para publicar?</summary><p>Você pode publicar sem conta, mas com conta seus pedidos ficam em “Meus pedidos”, você recebe avisos de novas respostas e pode editar, renovar e encerrar. Pedidos sem conta podem ser reivindicados depois por uma conta com o mesmo WhatsApp.</p></details>
    <details><summary>Por quanto tempo meu pedido fica no ar?</summary><p>30 dias. Depois disso ele expira e o dono pode renovar por mais 30 dias.</p></details>
    <details><summary>Como sei se quem respondeu é confiável?</summary><p>Veja a reputação (média e quantidade de avaliações) na resposta. Só o dono do pedido pode avaliar quem respondeu.</p></details>
  </section>

  <section class="secao">
    <h2>Sobre o Procuro</h2>
    <p>O Procuro é um marketplace ao contrário, feito em Goiânia – GO, para quem não acha o que precisa. Em vez de procurar anúncio por anúncio, você posta o que procura e quem tem responde.</p>
    <p>Contato: WhatsApp <a href="https://wa.me/5562982442254" target="_blank" rel="noopener">+55 62 98244-2254</a> · E-mail <a href="mailto:falecommarcusbrito@gmail.com">falecommarcusbrito@gmail.com</a></p>
  </section>`;

  document.getElementById('btn-filtrar').onclick = () => {
    filters.q = document.getElementById('f-q').value.trim();
    filters.type = document.getElementById('f-type').value;
    filters.uf = document.getElementById('f-uf').value;
    filters.categoria = document.getElementById('f-cat').value;
    filters.sort = document.getElementById('f-sort').value;
    filters.mostrar_atendidos = document.getElementById('f-atendidos').checked;
    viewHome();
  };
  document.getElementById('f-type').onchange = (e) => { filters.type = e.target.value; filters.categoria = ''; viewHome(); };
  await carregarLista();
}
async function carregarLista() {
  const lista = document.getElementById('lista');
  if (!lista) return;
  const params = new URLSearchParams();
  if (filters.type) params.set('type', filters.type);
  if (filters.q) params.set('q', filters.q);
  if (filters.uf) params.set('uf', filters.uf);
  if (filters.categoria) params.set('categoria', filters.categoria);
  if (filters.mostrar_atendidos) params.set('mostrar_atendidos', '1');
  if (filters.sort) params.set('sort', filters.sort);
  try {
    const rows = await api('/api/requests?' + params.toString());
    lista.innerHTML = rows.length ? rows.map(pedidoCard).join('')
      : '<p class="muted">Nenhum pedido encontrado. <a href="#/publicar">Seja o primeiro a publicar!</a></p>';
  } catch (e) { lista.innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
}

function viewPublicar() {
  const u = currentUser;
  app.innerHTML = `<h2>Publicar um pedido</h2>
  <form class="card" id="form-pedido" enctype="multipart/form-data">
    <div class="aviso">Ao publicar, você concorda com os <a href="#/termos">Termos de Uso</a> e a <a href="#/privacidade">Política de Privacidade</a>. Seu nome e seu WhatsApp ficarão visíveis no pedido para quem quiser responder.</div>
    <div id="msg"></div>
    <div class="row">
      <div><label>Tipo *</label><select name="type" id="p-type"><option value="produto">Produto</option><option value="servico">Serviço</option></select></div>
      <div><label>Categoria *</label><select name="category" id="p-cat"></select></div>
    </div>
    <label>Título *</label><input name="title" required maxlength="120" placeholder="Ex.: Peça para Uno 2015, troca de óleo, geladeira usada…">
    <label>Descrição *</label><textarea name="description" required placeholder="Descreva o que você procura: modelo, ano, tamanho, detalhes…"></textarea>
    <div class="row3">
      <div><label>Cidade *</label><input name="city" required placeholder="Ex.: Goiânia"></div>
      <div><label>UF *</label><select name="uf" required>${UFS.map(x => `<option ${x === 'GO' ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div><label>Orçamento (R$, opcional)</label><input name="budget" type="number" min="0" step="0.01" placeholder="Ex.: 500"></div>
    </div>
    <label class="checkbox"><input type="checkbox" name="urgent" value="1"> Preciso logo (urgente)</label>
    <div class="row">
      <div><label>Seu nome *</label><input name="name" required value="${u ? esc(u.name) : ''}"></div>
      <div><label>Seu WhatsApp *</label><input name="whatsapp" required placeholder="(62) 99999-9999" value="${u ? esc(u.whatsapp) : ''}"></div>
    </div>
    <label>Fotos (até 3, opcional)</label><input type="file" name="photos" accept="image/*" multiple>
    <p class="muted small">O pedido fica no ar por 30 dias e pode ser renovado.</p>
    <button class="btn btn-primary" type="submit">Publicar pedido</button>
    ${u ? '' : '<p class="muted small">Dica: <a href="#/cadastro">crie uma conta</a> para acompanhar suas respostas e gerenciar seus pedidos em “Meus pedidos”.</p>'}
  </form>`;
  const fillCats = () => {
    const t = document.getElementById('p-type').value;
    document.getElementById('p-cat').innerHTML = categories[t].map(c => `<option>${esc(c)}</option>`).join('');
  };
  document.getElementById('p-type').onchange = fillCats;
  fillCats();
  document.getElementById('form-pedido').onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById('msg');
    try {
      const fd = new FormData(e.target);
      const r = await apiForm('/api/requests', fd);
      location.hash = '#/pedido/' + r.id;
    } catch (err) { msg.innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
}

async function viewPedido(id) {
  app.innerHTML = '<p class="muted">Carregando pedido…</p>';
  let data;
  try { data = await api('/api/requests/' + id); }
  catch { app.innerHTML = '<p class="erro">Pedido não encontrado ou removido.</p><p><a href="#/">Voltar para os pedidos</a></p>'; return; }
  const r = data.request;
  const orc = brl(r.budget);
  app.innerHTML = `
  <article class="pedido">
    <h2>${esc(r.title)}</h2>
    <div class="tags">
      <span class="tag">${r.type === 'produto' ? 'Produto' : 'Serviço'}</span>
      <span class="tag">${esc(r.category)}</span>
      <span class="tag">${esc(r.city)} – ${esc(r.uf)}</span>
      ${orc ? `<span class="tag orcamento">Orçamento: ${orc}</span>` : ''}
      ${r.urgent ? '<span class="tag urgente">Preciso logo</span>' : ''}
      ${r.status === 'closed' ? '<span class="tag atendido">Atendido</span>' : ''}
      <span class="tag">Expira em ${dataBR(r.expires_at)}</span>
    </div>
    <p>${esc(r.description)}</p>
    ${fotoHtml(r.photos)}
    <p class="muted">${esc(r.name)} · publicado em ${dataBR(r.created_at)}</p>
    <div class="acoes">
      <a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="${waLink(r.whatsapp, `Olá! Vi seu pedido "${r.title}" no Procuro.`)}">Chamar no WhatsApp</a>
      <button class="btn btn-sm" onclick="compartilhar(${r.id}, '${esc(r.title).replace(/'/g, "\\'")}')">Compartilhar</button>
      <button class="link-btn" onclick="denunciar('request', ${r.id})">Denunciar pedido</button>
      ${data.mine ? `<button class="btn btn-sm" onclick="editarPedido(${r.id})">Editar</button>
        ${r.status === 'open' ? `<button class="btn btn-sm" onclick="encerrarPedido(${r.id})">Encerrar (atendido)</button>` : ''}
        <button class="btn btn-sm" onclick="renovarPedido(${r.id})">Renovar por 30 dias</button>
        <button class="btn btn-danger btn-sm" onclick="excluirPedido(${r.id})">Excluir</button>` : ''}
    </div>
  </article>

  <h3>Respostas (${data.responses.length})</h3>
  <div id="respostas">${data.responses.length ? data.responses.map(respHtml).join('') : '<p class="muted">Ninguém respondeu ainda. Seja o primeiro!</p>'}</div>

  ${r.status === 'open' ? `
  <form class="card" id="form-resposta" enctype="multipart/form-data">
    <h3>Responder a este pedido</h3>
    <div id="msg-resp"></div>
    <div class="row">
      <div><label>Seu nome ou loja *</label><input name="name" required value="${currentUser ? esc(currentUser.name) : ''}"></div>
      <div><label>Seu WhatsApp *</label><input name="whatsapp" required placeholder="(62) 99999-9999" value="${currentUser ? esc(currentUser.whatsapp) : ''}"></div>
    </div>
    <label>Mensagem *</label><textarea name="message" required placeholder="Descreva o que você oferece, condições, prazo…"></textarea>
    <div class="row">
      <div><label>Preço (R$, opcional)</label><input name="price" type="number" min="0" step="0.01"></div>
      <div><label>Foto (1, opcional)</label><input type="file" name="photo" accept="image/*"></div>
    </div>
    <button class="btn btn-primary" type="submit">Enviar resposta</button>
  </form>` : '<p class="muted">Este pedido foi encerrado e não aceita mais respostas.</p>'}
  <div id="editar"></div>`;

  function respHtml(x) {
    const preco = brl(x.price);
    return `<div class="resposta">
      <div class="cab"><strong>${esc(x.name)}</strong><span class="reputacao">${starsHtml(x.rating_avg, x.rating_count)}</span></div>
      <p>${esc(x.message)}</p>
      ${preco ? `<p><strong>Preço: ${preco}</strong></p>` : ''}
      ${x.photo ? `<div class="fotos"><img src="${esc(x.photo)}" alt="Foto da resposta" loading="lazy"></div>` : ''}
      <p class="muted small">${dataBR(x.created_at)}</p>
      <div class="acoes">
        <a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="${waLink(x.whatsapp, `Olá! Vi sua resposta ao pedido "${r.title}" no Procuro.`)}">Chamar no WhatsApp</a>
        <button class="link-btn" onclick="denunciar('response', ${x.id})">Denunciar</button>
        ${data.mine ? `<span class="avaliar">Avaliar: ${[1, 2, 3, 4, 5].map(s => `<button class="link-btn" onclick="avaliar(${x.id}, ${s})">${s}★</button>`).join('')}</span>` : ''}
        ${(currentUser && (x.user_id === currentUser.id || data.mine)) ? `<button class="link-btn" onclick="excluirResposta(${x.id})">Excluir resposta</button>` : ''}
      </div>
    </div>`;
  }
  window.avaliar = async (respId, stars) => {
    try { await api('/api/responses/' + respId + '/rate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stars }) }); alert('Avaliação registrada. Obrigado!'); viewPedido(id); }
    catch (e) { alert(e.message); }
  };
  window.encerrarPedido = async (pid) => { if (!confirm('Encerrar o pedido como atendido?')) return; await api('/api/requests/' + pid + '/close', { method: 'POST' }); viewPedido(id); };
  window.renovarPedido = async (pid) => { await api('/api/requests/' + pid + '/renew', { method: 'POST' }); alert('Pedido renovado por mais 30 dias.'); viewPedido(id); };
  window.excluirPedido = async (pid) => { if (!confirm('Excluir este pedido e suas respostas?')) return; await api('/api/requests/' + pid, { method: 'DELETE' }); location.hash = '#/'; };
  window.excluirResposta = async (rid) => { if (!confirm('Excluir esta resposta?')) return; await api('/api/responses/' + rid, { method: 'DELETE' }); viewPedido(id); };
  window.editarPedido = (pid) => {
    document.getElementById('editar').innerHTML = `<form class="card" id="form-editar">
      <h3>Editar pedido</h3>
      <label>Título</label><input name="title" value="${esc(r.title)}">
      <label>Descrição</label><textarea name="description">${esc(r.description)}</textarea>
      <div class="row"><div><label>Cidade</label><input name="city" value="${esc(r.city)}"></div>
      <div><label>Orçamento (R$)</label><input name="budget" type="number" step="0.01" value="${r.budget == null ? '' : r.budget}"></div></div>
      <label class="checkbox"><input type="checkbox" name="urgent" value="1" ${r.urgent ? 'checked' : ''}> Preciso logo</label>
      <button class="btn btn-primary" type="submit">Salvar</button></form>`;
    document.getElementById('form-editar').onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = { title: fd.get('title'), description: fd.get('description'), city: fd.get('city'), budget: fd.get('budget') || null, urgent: !!fd.get('urgent') };
      try { await api('/api/requests/' + pid, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); viewPedido(id); }
      catch (err) { alert(err.message); }
    };
  };
  const fr = document.getElementById('form-resposta');
  if (fr) fr.onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById('msg-resp');
    try { await apiForm('/api/requests/' + id + '/responses', new FormData(e.target)); viewPedido(id); }
    catch (err) { msg.innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
}

function viewLogin() {
  app.innerHTML = `<h2>Entrar</h2>
  <form class="card" id="form-login" style="max-width:480px">
    <div id="msg"></div>
    <label>E-mail</label><input name="email" type="email" required>
    <label>Senha</label><input name="password" type="password" required>
    <button class="btn btn-primary" type="submit">Entrar</button>
    <p class="muted">Ainda não tem conta? <a href="#/cadastro">Criar conta</a></p>
  </form>`;
  document.getElementById('form-login').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById('msg');
    try {
      await api('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: fd.get('email'), password: fd.get('password') }) });
      await refreshUser(); location.hash = '#/meus-pedidos';
    } catch (err) {
      if (err.message.includes('não verificada')) { location.hash = '#/verificar?email=' + encodeURIComponent(fd.get('email')); return; }
      msg.innerHTML = `<div class="erro">${esc(err.message)}</div>`;
    }
  };
}

function viewCadastro() {
  app.innerHTML = `<h2>Criar conta</h2>
  <form class="card" id="form-cadastro" style="max-width:520px">
    <div id="msg"></div>
    <label>Nome *</label><input name="name" required>
    <label>WhatsApp *</label><input name="whatsapp" required placeholder="(62) 99999-9999">
    <label>Seu e-mail (reserva: recebe o código se o WhatsApp falhar) *</label><input name="email" type="email" required>
    <label>Senha *</label><input name="password" type="password" required minlength="6">
    <p class="muted small">Ao criar a conta, você concorda com os <a href="#/termos">Termos de Uso</a> e a <a href="#/privacidade">Política de Privacidade</a>. Sua senha é guardada apenas de forma embaralhada (hash) e nunca é mostrada a ninguém.</p>
    <button class="btn btn-primary" type="submit">Criar conta e enviar código</button>
    <p class="muted">Já tem conta? <a href="#/login">Entrar</a></p>
  </form>`;
  document.getElementById('form-cadastro').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById('msg');
    try {
      const d = await api('/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: fd.get('name'), whatsapp: fd.get('whatsapp'), email: fd.get('email'), password: fd.get('password') }) });
      sessionStorage.setItem('procuro_verify', JSON.stringify(d));
      location.hash = '#/verificar?email=' + encodeURIComponent(fd.get('email'));
    } catch (err) { msg.innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
}

function viewVerificar() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const email = params.get('email') || '';
  const saved = JSON.parse(sessionStorage.getItem('procuro_verify') || 'null');
  app.innerHTML = `<h2>Confirmar sua conta</h2>
  <div class="card" style="max-width:520px">
    <div id="msg"></div>
    ${saved && saved.channel === 'whatsapp' ? '<div class="ok">Enviamos o código de 6 números pelo <strong>WhatsApp</strong>. Confira suas mensagens.</div>' : ''}
    ${saved && saved.channel === 'email' ? '<div class="ok">Enviamos o código de 6 números para o seu <strong>e-mail</strong>.</div>' : ''}
    ${saved && saved.channel === 'screen' ? `<div class="aviso"><strong>Atenção:</strong> ${esc(saved.warning || '')}</div><div class="codigo-destaque">${esc(saved.code || '')}</div>` : ''}
    <form id="form-verificar">
      <label>E-mail</label><input name="email" type="email" required value="${esc(email)}">
      <label>Código de 6 números</label><input name="code" required maxlength="6" inputmode="numeric" placeholder="000000">
      <button class="btn btn-primary" type="submit">Confirmar código</button>
    </form>
    <p><button class="link-btn" id="btn-reenviar">Enviar o código novamente</button></p>
    <p class="muted small">O código vale por 30 minutos.</p>
  </div>`;
  document.getElementById('form-verificar').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById('msg');
    try {
      await api('/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: fd.get('email'), code: fd.get('code') }) });
      sessionStorage.removeItem('procuro_verify');
      await refreshUser(); location.hash = '#/meus-pedidos';
    } catch (err) { msg.innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
  document.getElementById('btn-reenviar').onclick = async () => {
    const msg = document.getElementById('msg');
    try {
      const d = await api('/api/auth/resend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      sessionStorage.setItem('procuro_verify', JSON.stringify(d));
      location.hash = '#/verificar?email=' + encodeURIComponent(email); location.reload();
    } catch (err) { msg.innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
}

async function viewMeusPedidos() {
  if (!currentUser) { location.hash = '#/login'; return; }
  app.innerHTML = `<h2>Meus pedidos <span id="sino-area"></span></h2>
  <div id="avisos"></div>
  <div id="lista-meus"><p class="muted">Carregando…</p></div>`;
  try {
    const notif = await api('/api/me/notifications');
    document.getElementById('avisos').innerHTML = notif.items.length
      ? `<div class="card"><h3>Avisos (${notif.unread} não lido(s))</h3>${notif.items.map(n => `<p class="${n.is_read ? 'muted' : ''}">${esc(n.message)} <span class="muted small">${dataBR(n.created_at)}</span> ${n.request_id ? `<a href="#/pedido/${n.request_id}">Ver pedido</a>` : ''}</p>`).join('')}<button class="btn btn-sm" id="btn-ler">Marcar todos como lidos</button></div>`
      : '<p class="muted">Nenhum aviso ainda. Quando alguém responder aos seus pedidos, aparece aqui.</p>';
    document.getElementById('btn-ler') && (document.getElementById('btn-ler').onclick = async () => { await api('/api/me/notifications/read', { method: 'POST' }); viewMeusPedidos(); loadBell(); });
  } catch { /* sem avisos */ }
  try {
    const rows = await api('/api/me/requests');
    document.getElementById('lista-meus').innerHTML = rows.length ? rows.map(r => {
      const expirado = new Date(r.expires_at) < new Date();
      return `<div class="pedido"><h3><a href="#/pedido/${r.id}">${esc(r.title)}</a></h3>
      <div class="tags"><span class="tag">${r.type === 'produto' ? 'Produto' : 'Serviço'}</span><span class="tag">${esc(r.category)}</span>
      <span class="tag">${esc(r.city)} – ${esc(r.uf)}</span>${r.status === 'closed' ? '<span class="tag atendido">Atendido</span>' : ''}${expirado ? '<span class="tag urgente">Expirado</span>' : ''}</div>
      <p class="muted small">${r.responses_count} resposta(s) · expira em ${dataBR(r.expires_at)}</p>
      <div class="acoes">
        ${r.status === 'open' ? `<button class="btn btn-sm" onclick="encerrarMeu(${r.id})">Encerrar</button>` : ''}
        <button class="btn btn-sm" onclick="renovarMeu(${r.id})">Renovar por 30 dias</button>
        <button class="btn btn-danger btn-sm" onclick="excluirMeu(${r.id})">Excluir</button>
        <a class="btn btn-sm" href="#/pedido/${r.id}">Ver pedido</a>
      </div></div>`;
    }).join('') : '<p class="muted">Você ainda não tem pedidos. <a href="#/publicar">Publicar o primeiro</a></p>';
  } catch (e) { document.getElementById('lista-meus').innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
  window.encerrarMeu = async (id) => { await api('/api/requests/' + id + '/close', { method: 'POST' }); viewMeusPedidos(); };
  window.renovarMeu = async (id) => { await api('/api/requests/' + id + '/renew', { method: 'POST' }); alert('Pedido renovado por mais 30 dias.'); viewMeusPedidos(); };
  window.excluirMeu = async (id) => { if (!confirm('Excluir este pedido?')) return; await api('/api/requests/' + id, { method: 'DELETE' }); viewMeusPedidos(); };
}

// ---------- páginas legais ----------
const LEGAL = {
  privacidade: { titulo: 'Política de Privacidade', html: `
    <p><strong>Última atualização:</strong> dezembro de 2026. Contato do responsável: <a href="mailto:falecommarcusbrito@gmail.com">falecommarcusbrito@gmail.com</a>.</p>
    <h3>O que coletamos</h3>
    <p><strong>Pedidos e respostas:</strong> título, descrição, cidade/UF, orçamento, nome e WhatsApp informados por você — esses dados ficam visíveis no aplicativo para que outras pessoas possam responder e entrar em contato.</p>
    <p><strong>Conta (quando você cria uma):</strong> nome, WhatsApp, e-mail e senha. A senha é guardada <strong>apenas de forma embaralhada (hash)</strong> — nem o responsável pelo app consegue ver a sua senha. O e-mail é usado para: enviar o código de verificação da conta, avisar sobre respostas aos seus pedidos (quando aplicável) e recuperar o acesso. O e-mail não é vendido nem compartilhado com terceiros para propaganda.</p>
    <p><strong>Fotos:</strong> as imagens que você envia em pedidos e respostas ficam guardadas no servidor e são exibidas no aplicativo.</p>
    <p><strong>Denúncias e avaliações:</strong> guardamos denúncias (sem identificar quem denunciou publicamente) e avaliações de 1 a 5 estrelas entre usuários.</p>
    <h3>Para que usamos</h3>
    <p>Exibir pedidos e respostas, ligar quem procura com quem vende ou presta serviço, avisar sobre novas respostas, moderar conteúdo denunciado e manter a segurança do aplicativo.</p>
    <h3>Seus direitos</h3>
    <p>Você pode editar ou excluir seus pedidos e respostas quando estiver logado, encerrar sua conta pedindo pelo e-mail de contato, e pedir a remoção dos seus dados. Pedidos expiram automaticamente após 30 dias se não forem renovados.</p>
    <h3>Cookies</h3>
    <p>Usamos apenas um cookie de sessão para manter você logado. Não usamos cookies de rastreamento de terceiros para propaganda.</p>` },
  termos: { titulo: 'Termos de Uso', html: `
    <p><strong>Última atualização:</strong> dezembro de 2026.</p>
    <h3>O que é o Procuro</h3>
    <p>O Procuro é um marketplace reverso: você publica o que procura comprar ou contratar, e quem tem o produto ou presta o serviço responde com o preço.</p>
    <h3>Regras</h3>
    <ul>
      <li>Publique apenas pedidos verdadeiros, com informações corretas.</li>
      <li>Não publique conteúdo ilegal, ofensivo, enganoso ou que infrinja direitos de terceiros.</li>
      <li>Você é responsável pelo que publica e pelo que negocia.</li>
      <li>Pedidos e respostas podem ser escondidos após 3 denúncias, para moderação.</li>
      <li>Pedidos expiram após 30 dias e podem ser renovados pelo dono.</li>
    </ul>
    <h3>Negociação e pagamento</h3>
    <p><strong>Não há pagamento dentro do aplicativo.</strong> A negociação e o pagamento acontecem fora do app, direto entre as partes, pelo WhatsApp. O Procuro não participa da venda, não cobra comissão e não se responsabiliza por produtos, serviços, pagamentos ou entregas combinados entre os usuários.</p>
    <h3>Contas</h3>
    <p>Você é responsável por manter sua senha em segredo. Só o dono pode editar, renovar, encerrar ou excluir seus pedidos.</p>
    <h3>Encerramento</h3>
    <p>O responsável pode remover conteúdo que viole estes termos e encerrar contas que façam uso indevido do aplicativo.</p>` },
  seguranca: { titulo: 'Dicas de Segurança', html: `
    <ul>
      <li><strong>Desconfie de preços muito abaixo do mercado.</strong> Ofertas boas demais costumam ser golpe.</li>
      <li><strong>Não pague nada adiantado</strong> sem conhecer quem vende ou presta o serviço.</li>
      <li><strong>Confira o produto ou o serviço antes de pagar</strong>, de preferência em local público e movimentado.</li>
      <li><strong>Não compartilhe senhas nem códigos de verificação</strong> com ninguém — nem com quem diz ser do Procuro.</li>
      <li><strong>Negocie pelo WhatsApp</strong> e guarde as conversas como comprovante do combinado.</li>
      <li><strong>Denuncie</strong> pedidos e respostas suspeitas usando o botão Denunciar.</li>
      <li><strong>Cuidado com links estranhos</strong> enviados por desconhecidos.</li>
    </ul>
    <p>Em caso de golpe, procure a polícia e guarde os prints da conversa. Contato do Procuro: <a href="mailto:falecommarcusbrito@gmail.com">falecommarcusbrito@gmail.com</a>.</p>` }
};
function viewLegal(key) {
  const p = LEGAL[key];
  app.innerHTML = `<div class="card"><h2>${p.titulo}</h2>${p.html}<p><a href="#/">Voltar para a página inicial</a></p></div>`;
}

// ---------- admin WhatsApp ----------
async function viewAdminWhatsapp() {
  app.innerHTML = `<h2>Configuração do WhatsApp (administrador)</h2>
  <div class="card" style="max-width:640px">
    <div id="msg"></div>
    <div id="status"><p class="muted">Carregando…</p></div>
    <form id="form-admin">
      <label>Token da Meta (WhatsApp Cloud API)</label>
      <input name="token" type="password" autocomplete="off" placeholder="Já salvo — deixe vazio para manter">
      <label>ID do número de telefone</label>
      <input name="phone_number_id" autocomplete="off" placeholder="Já salvo — deixe vazio para manter">
      <label>Nome do modelo (template) de autenticação</label>
      <input name="template" autocomplete="off" placeholder="Ex.: codigo_verificacao">
      <label>Idioma do modelo</label>
      <input name="language" value="pt_BR">
      <label>Senha do administrador</label>
      <input name="admin_password" type="password" required autocomplete="off" placeholder="Criada no primeiro salvamento">
      <p class="muted small">O token e o ID do número ficam guardados só no servidor e nunca aparecem de volta na tela. Na primeira vez que salvar, a senha que você digitar vira a senha do administrador.</p>
      <button class="btn btn-primary" type="submit">Salvar configuração</button>
    </form>
    <hr>
    <h3>Enviar mensagem de teste</h3>
    <form id="form-teste">
      <label>WhatsApp de destino (com DDD)</label>
      <input name="to" required placeholder="(62) 99999-9999">
      <label>Senha do administrador</label>
      <input name="admin_password" type="password" required>
      <button class="btn" type="submit">Enviar código de teste</button>
    </form>
    <hr>
    <h3>Como pegar esses dados na Meta</h3>
    <ol>
      <li>Entre em <strong>business.facebook.com</strong> e abra o portfólio da empresa.</li>
      <li>Em <strong>WhatsApp Manager</strong>, cadastre o número de telefone do app e anote o <strong>ID do número</strong> (Phone Number ID).</li>
      <li>Crie um modelo de mensagem da categoria <strong>Authentication</strong> com o código de 6 números, por exemplo: “Seu código do Procuro é {{1}}.”, e aguarde a aprovação da Meta. Anote o <strong>nome do modelo</strong>.</li>
      <li>Em <strong>Configurações do negócio → Usuários → Usuários do sistema</strong>, crie um usuário do sistema com a permissão <strong>whatsapp_business_messaging</strong> e gere o <strong>token</strong> permanente.</li>
      <li>Cole os três dados aqui e salve. Depois use o teste acima para confirmar que o código chega no WhatsApp.</li>
    </ol>
    <p class="muted small">O envio do código funciona assim: <strong>WhatsApp primeiro</strong> (com o modelo aprovado); se o WhatsApp falhar, o <strong>e-mail entra como reserva</strong> automaticamente; se nenhum dos dois enviar, o código aparece na tela com aviso.</p>
  </div>`;
  const st = await api('/api/admin/whatsapp/status');
  document.getElementById('status').innerHTML = st.configurado
    ? `<div class="ok">Envio por WhatsApp ligado. Modelo: <strong>${esc(st.template)}</strong> (${esc(st.language)}).</div>`
    : `<div class="aviso">Envio por WhatsApp ainda não configurado. Enquanto isso, o código é enviado por e-mail (ou aparece na tela com aviso, se o e-mail também falhar).</div>`;
  document.getElementById('form-admin').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById('msg');
    try {
      const d = await api('/api/admin/whatsapp/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: fd.get('token'), phone_number_id: fd.get('phone_number_id'), template: fd.get('template'), language: fd.get('language'), admin_password: fd.get('admin_password') }) });
      msg.innerHTML = `<div class="ok">Configuração salva. Envio por WhatsApp ${d.configurado ? 'ligado' : 'ainda incompleto'}.</div>`;
      viewAdminWhatsapp();
    } catch (err) { msg.innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
  document.getElementById('form-teste').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById('msg');
    try {
      const d = await api('/api/admin/whatsapp/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: fd.get('to'), admin_password: fd.get('admin_password') }) });
      msg.innerHTML = `<div class="ok">${esc(d.message)}</div>`;
    } catch (err) { msg.innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
}

// ---------- roteador ----------
async function route() {
  const h = location.hash || '#/';
  const [pathPart] = h.slice(2).split('?');
  const parts = pathPart.split('/').filter(Boolean);
  if (parts[0] === 'pedido' && parts[1]) return viewPedido(parts[1]);
  if (parts[0] === 'publicar') return viewPublicar();
  if (parts[0] === 'login') return viewLogin();
  if (parts[0] === 'cadastro') return viewCadastro();
  if (parts[0] === 'verificar') return viewVerificar();
  if (parts[0] === 'meus-pedidos') return viewMeusPedidos();
  if (parts[0] === 'privacidade') return viewLegal('privacidade');
  if (parts[0] === 'termos') return viewLegal('termos');
  if (parts[0] === 'seguranca') return viewLegal('seguranca');
  if (parts[0] === 'admin-whatsapp') return viewAdminWhatsapp();
  return viewHome();
}
window.addEventListener('hashchange', route);
(async () => {
  try { categories = await api('/api/categories'); } catch { /* usa vazio */ }
  await refreshUser();
  route();
})();
