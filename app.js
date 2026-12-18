/* Contagem de Estoque — Caminhões Oficina (PWA, funciona offline)
   Os dados ficam no próprio tablet (IndexedDB). */
"use strict";
/* Melhoria futura (combinado para depois dos testes): subir planilha do SAP para atualizar as bases.
   O código já está pronto em importarBase(); para ligar, troque para true. */
const IMPORTAR_PLANILHA_ATIVO = false;

/* ---------------- Armazenamento ---------------- */
const DB = (() => {
  let idb = null; const mem = new Map();
  const abrir = () => new Promise(res => {
    try {
      const r = indexedDB.open("contagem-estoque", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => { idb = r.result; res(); };
      r.onerror = () => res();
    } catch (e) { res(); }
  });
  const tx = (modo, fn) => new Promise((res, rej) => {
    const t = idb.transaction("kv", modo); const s = t.objectStore("kv"); const out = fn(s);
    t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined); t.onerror = () => rej(t.error);
  });
  return {
    abrir,
    async get(k) { if (!idb) return mem.get(k); return tx("readonly", s => s.get(k)); },
    async set(k, v) { if (!idb) { mem.set(k, v); return; } return tx("readwrite", s => s.put(v, k)); },
    async del(k) { if (!idb) { mem.delete(k); return; } return tx("readwrite", s => s.delete(k)); },
    async keys() { if (!idb) return [...mem.keys()]; return tx("readonly", s => s.getAllKeys()); },
    persistente() { return !!idb; }
  };
})();

/* ---------------- Utilidades ---------------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const agora = () => new Date().toISOString();
const fmtData = iso => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const depId = d => String(d || "").toUpperCase().replace(/^LCO(\d)$/, "LC0$1").trim();

function aviso(msg, ms = 2200) {
  const a = $("#aviso"); a.textContent = msg; a.classList.add("mostra");
  clearTimeout(aviso.t); aviso.t = setTimeout(() => a.classList.remove("mostra"), ms);
}
function modal(html, aoMontar) {
  $("#modalCaixa").innerHTML = html; $("#modal").hidden = false; aoMontar && aoMontar($("#modalCaixa"));
}
function fecharModal() { $("#modal").hidden = true; $("#modalCaixa").innerHTML = ""; }
function confirmar(titulo, texto, botoes) {
  return new Promise(res => {
    modal(`<h2 style="margin-top:0">${esc(titulo)}</h2><p>${texto}</p><div class="linha fim">${botoes.map((b, i) => `<button data-i="${i}" class="${b.cls || ""}">${esc(b.t)}</button>`).join("")}</div>`,
      c => c.querySelectorAll("button[data-i]").forEach(b => b.onclick = () => { fecharModal(); res(botoes[+b.dataset.i].v); }));
  });
}
async function hashPin(pin, sal) {
  const dados = new TextEncoder().encode(sal + ":" + pin);
  if (window.crypto && crypto.subtle) {
    const h = await crypto.subtle.digest("SHA-256", dados);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 5381; for (const b of dados) h = ((h << 5) + h + b) >>> 0; return "x" + h.toString(16);
}

/* ---------------- Estado ---------------- */
const S = { usuarios: [], caminhoes: [], sessao: null };
const salvarUsuarios = () => DB.set("usuarios", S.usuarios);
const salvarCaminhoes = () => DB.set("caminhoes", S.caminhoes);
async function listarContagens() {
  const ks = (await DB.keys()).filter(k => String(k).startsWith("c:"));
  const out = []; for (const k of ks) out.push(await DB.get(k));
  return out.filter(Boolean).sort((a, b) => b.inicio.localeCompare(a.inicio));
}
const salvarContagem = c => DB.set("c:" + c.id, c);
const contagemAberta = (lista, truckId) => lista.find(c => c.truckId === truckId && c.status === "aberta");

/* ---------------- Inicialização ---------------- */
async function iniciar() {
  const C = window.APP_CONFIG || {}; const cores = C.cores || {};
  const map = { primaria: "--primaria", primariaEscura: "--primaria-escura", destaque: "--destaque", alerta: "--alerta", perigo: "--perigo", fundo: "--fundo" };
  for (const k in map) if (cores[k]) document.documentElement.style.setProperty(map[k], cores[k]);
  $("#empresa").textContent = C.empresa || ""; $("#subtitulo").textContent = C.titulo || "";
  if (C.logo) { $("#logo").src = C.logo; $("#logo").hidden = false; }
  await DB.abrir();
  S.usuarios = (await DB.get("usuarios")) || [];
  S.caminhoes = await DB.get("caminhoes");
  if (!S.caminhoes) { S.caminhoes = (window.BASES_INICIAIS || []).map(b => ({ ...b, ativo: true })); await salvarCaminhoes(); }
  try { const s = JSON.parse(localStorage.getItem("sessao") || "null"); if (s) S.sessao = S.usuarios.find(u => u.mat === s && u.ativo) || null; } catch (e) {}
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  rota();
}
function rota() {
  topo();
  if (!S.usuarios.length) return telaPrimeiroAcesso();
  if (!S.sessao) return telaLogin();
  telaCaminhoes();
}
function topo() {
  const u = S.sessao; const el = $("#usuarioTopo");
  if (!u) { el.innerHTML = ""; return; }
  el.innerHTML = `<span>${esc(u.nome)} · ${esc(u.mat)}</span>
    ${u.admin ? `<button class="b-claro" id="btAdmin">Administração</button>` : ""}
    <button class="b-claro" id="btSair">Sair</button>`;
  $("#btSair").onclick = () => { S.sessao = null; localStorage.removeItem("sessao"); rota(); };
  if (u.admin) $("#btAdmin").onclick = telaAdmin;
}

/* ---------------- Login ---------------- */
function telaPrimeiroAcesso() {
  $("#tela").innerHTML = `<div class="login cartao">
    <h1>Primeiro acesso</h1>
    <p class="suave">Cadastre o administrador. Ele poderá cadastrar e bloquear os outros usuários.</p>
    <label>Matrícula</label><input id="mat" inputmode="numeric" autocomplete="off">
    <label>Nome</label><input id="nome" autocomplete="off">
    <label>PIN / senha (mínimo 4 dígitos)</label><input id="pin" type="password" inputmode="numeric">
    <label>Repita o PIN</label><input id="pin2" type="password" inputmode="numeric">
    <div style="margin-top:18px"><button id="ok" class="b-ok" style="width:100%">Criar administrador</button></div></div>`;
  $("#ok").onclick = async () => {
    const mat = $("#mat").value.trim(), nome = $("#nome").value.trim(), pin = $("#pin").value;
    if (!mat || !nome) return aviso("Preencha matrícula e nome");
    if (pin.length < 4) return aviso("O PIN precisa ter pelo menos 4 dígitos");
    if (pin !== $("#pin2").value) return aviso("Os PINs não conferem");
    const sal = novoId();
    S.usuarios.push({ mat, nome, sal, hash: await hashPin(pin, sal), admin: true, ativo: true, criado: agora() });
    await salvarUsuarios(); aviso("Administrador criado. Faça o login."); rota();
  };
}
function telaLogin() {
  $("#tela").innerHTML = `<div class="login cartao">
    <h1>Entrar</h1>
    <label>Matrícula</label><input id="mat" inputmode="numeric" autocomplete="username">
    <label>PIN / senha</label><input id="pin" type="password" inputmode="numeric" autocomplete="current-password">
    <div style="margin-top:18px"><button id="ok" style="width:100%">Entrar</button></div></div>`;
  const entrar = async () => {
    const mat = $("#mat").value.trim(), pin = $("#pin").value;
    const u = S.usuarios.find(x => x.mat === mat);
    if (!u || (await hashPin(pin, u.sal)) !== u.hash) return aviso("Matrícula ou PIN incorretos");
    if (!u.ativo) return aviso("Usuário bloqueado. Procure o administrador.");
    S.sessao = u; localStorage.setItem("sessao", u.mat); rota();
  };
  $("#ok").onclick = entrar; $("#pin").onkeydown = e => { if (e.key === "Enter") entrar(); };
  $("#mat").focus();
}

/* ---------------- Lista de caminhões ---------------- */
async function telaCaminhoes() {
  topo();
  const contagens = await listarContagens();
  const ativos = S.caminhoes.filter(c => c.ativo !== false);
  $("#tela").innerHTML = `<div class="linha" style="justify-content:space-between">
      <h1>Escolha o caminhão</h1><button class="b-sec b-peq" id="btHist">Minhas contagens</button></div>
    <input class="busca" id="filtro" placeholder="Buscar por depósito, veículo ou local…" autocomplete="off">
    <div class="grade" id="grade" style="margin-top:14px"></div>`;
  const desenhar = () => {
    const f = norm($("#filtro").value);
    $("#grade").innerHTML = ativos.filter(c => !f || norm([c.id, c.dep, c.veiculo, c.modelo, c.local].join(" ")).includes(f)).map(c => {
      const ab = contagemAberta(contagens, c.id);
      const ult = contagens.find(x => x.truckId === c.id && x.status === "finalizada");
      const selo = !c.itens.length ? `<span class="selo vazio">Base vazia</span>`
        : ab ? `<span class="selo andamento">Contagem em andamento</span>`
        : "";
      const dias = ult ? Math.floor((Date.now() - new Date(ult.fim)) / 864e5) : null;
      const cls = dias === null ? "vazio" : dias <= 30 ? "ok" : dias <= 60 ? "andamento" : "vazio";
      const ultHtml = `<div class="ultima ${cls}">${ult
        ? `🕒 Última contagem: <b>${fmtData(ult.fim)}</b><br>por ${esc(ult.usuario.nome)} · ${dias === 0 ? "hoje" : dias === 1 ? "ontem" : "há " + dias + " dias"}`
        : "Nunca contado neste app"}</div>`;
      return `<button class="caminhao ${ab ? "andamento" : ""}" data-id="${esc(c.id)}">
        <div class="dep">${esc(c.id)}</div>
        <div class="veic">Veículo ${esc(c.veiculo || "—")}</div>
        <div class="suave pequeno">${esc(c.modelo)}${c.local ? " · " + esc(c.local) : ""}</div>
        <div class="suave pequeno">${c.itens.length} itens</div>${selo}${ultHtml}</button>`;
    }).join("") || `<div class="vazio-msg">Nenhum caminhão encontrado.</div>`;
    $("#grade").querySelectorAll(".caminhao").forEach(b => b.onclick = () => abrirCaminhao(b.dataset.id, contagens));
  };
  $("#filtro").oninput = desenhar; desenhar();
  $("#btHist").onclick = () => telaHistorico(false);
}
async function abrirCaminhao(id, contagens) {
  const cam = S.caminhoes.find(c => c.id === id);
  const ab = contagemAberta(contagens, id);
  if (ab) return telaContagem(ab.id);
  if (!cam.itens.length) {
    const r = await confirmar("Base vazia", `O caminhão ${esc(id)} ainda não tem itens cadastrados. Você pode contar mesmo assim, adicionando cada item encontrado.`, [{ t: "Voltar", v: 0, cls: "b-sec" }, { t: "Contar assim mesmo", v: 1 }]);
    if (!r) return;
  }
  telaIniciar(cam);
}

/* ---------------- Iniciar contagem (foto opcional) ---------------- */
async function telaIniciar(cam) {
  let foto = null;
  const ult = (await listarContagens()).find(x => x.truckId === cam.id && x.status === "finalizada");
  $("#tela").innerHTML = `<div class="cartao" style="max-width:640px;margin:0 auto">
    <h1>Nova contagem · ${esc(cam.id)}</h1>
    <p>Veículo <b>${esc(cam.veiculo || "—")}</b> ${esc(cam.modelo)} ${cam.local ? "· " + esc(cam.local) : ""}<br>
      <span class="suave">${cam.itens.length} itens na base · Responsável: ${esc(S.sessao.nome)} (${esc(S.sessao.mat)})</span></p>
    <div class="ultima ${ult ? "ok" : "vazio"}">${ult ? `🕒 Última contagem: <b>${fmtData(ult.fim)}</b> por ${esc(ult.usuario.nome)} (${esc(ult.usuario.mat)})` : "Este caminhão ainda não foi contado neste app."}</div>
    <h2>Foto do caminhão ou da placa <span class="suave pequeno">(opcional)</span></h2>
    <input type="file" id="arqFoto" accept="image/*" capture="environment" hidden>
    <button class="b-sec" id="btFoto">📷 Tirar foto</button>
    <div id="prev"></div>
    <div class="linha fim" style="margin-top:22px">
      <button class="b-sec" id="voltar">Voltar</button><button class="b-ok" id="comecar">Começar contagem</button></div></div>`;
  $("#btFoto").onclick = () => $("#arqFoto").click();
  $("#arqFoto").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    foto = await reduzirFoto(f);
    $("#prev").innerHTML = `<img class="foto-prev" src="${foto}">`; $("#btFoto").textContent = "📷 Trocar foto";
  };
  $("#voltar").onclick = telaCaminhoes;
  $("#comecar").onclick = async () => {
    const c = {
      id: novoId(), truckId: cam.id, dep: cam.dep, veiculo: cam.veiculo, modelo: cam.modelo, local: cam.local,
      usuario: { mat: S.sessao.mat, nome: S.sessao.nome }, inicio: agora(), fim: null, status: "aberta",
      temFoto: !!foto, itens: cam.itens.map(i => ({ c: i.c, t: i.t, u: i.u, q: i.q })), qtd: {}, extras: []
    };
    if (foto) await DB.set("f:" + c.id, foto);
    await salvarContagem(c); telaContagem(c.id);
  };
}
function reduzirFoto(arquivo) {
  return new Promise(res => {
    const img = new Image(); const url = URL.createObjectURL(arquivo);
    img.onload = () => {
      const m = 1280, k = Math.min(1, m / Math.max(img.width, img.height));
      const cv = document.createElement("canvas"); cv.width = img.width * k; cv.height = img.height * k;
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      res(cv.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => res(null); img.src = url;
  });
}

/* ---------------- Tela de contagem (às cegas) ---------------- */
async function telaContagem(id) {
  const c = await DB.get("c:" + id);
  if (!c) return telaCaminhoes();
  const soLeitura = c.status !== "aberta";
  let filtro = "todos";
  $("#tela").innerHTML = `
    <div class="linha" style="justify-content:space-between"><h1 style="margin-bottom:4px">${esc(c.truckId)} · Veículo ${esc(c.veiculo || "—")}</h1>
      <button class="b-sec b-peq" id="voltar">← Caminhões</button></div>
    <div class="suave pequeno">Iniciada em ${fmtData(c.inicio)} por ${esc(c.usuario.nome)}${soLeitura ? " · <b>Finalizada em " + fmtData(c.fim) + "</b>" : ""}</div>
    <div class="barra-busca">
      <input class="busca" id="busca" placeholder="🔍 Digite o código ou o nome do material" autocomplete="off" inputmode="search">
      <div class="filtros"><button data-f="todos" class="ativo">Todos</button><button data-f="faltam">Faltam</button><button data-f="contados">Contados</button></div>
      <div class="progresso"><div id="prog"></div></div>
    </div>
    <div id="lista"></div>
    ${soLeitura ? "" : `<button class="b-sec" id="btExtra" style="width:100%;margin-top:8px">+ Encontrei um item que não está na lista</button>`}
    <div class="rodape"><div class="info" id="resumo"></div>
      ${soLeitura ? "" : `<button class="b-ok" id="btFim">Finalizar contagem</button>`}</div>`;

  const todos = () => [...c.itens.map(i => ({ ...i, extra: false })), ...c.extras.map(e => ({ c: e.c, t: e.t, u: e.u || "", extra: true }))];
  const valor = cod => c.qtd[cod] ? c.qtd[cod].v : "";
  const desenhar = () => {
    $("#lista").innerHTML = todos().map(i => `
      <div class="item ${valor(i.c) !== "" ? "contado" : ""}" data-c="${esc(i.c)}" data-busca="${esc(norm(i.c + " " + i.t))}">
        <div class="info"><div class="cod">${esc(i.c)}</div><div class="txt">${esc(i.t)}</div>
          <div class="um">${esc(i.u)}${i.extra ? " · <b>item fora da base</b>" : ""}</div></div>
        <div class="qtd">
          ${soLeitura ? "" : `<button data-a="-" aria-label="menos">−</button>`}
          <input type="text" inputmode="decimal" value="${esc(valor(i.c))}" ${soLeitura ? "readonly" : ""} aria-label="Quantidade de ${esc(i.c)}">
          ${soLeitura ? "" : `<button data-a="+" aria-label="mais">+</button>`}
        </div></div>`).join("") || `<div class="vazio-msg">Nenhum item. Use o botão abaixo para adicionar o que encontrar.</div>`;
    ligar(); aplicarFiltro(); atualizarResumo();
  };
  const atualizarResumo = () => {
    const tot = todos().length, cont = todos().filter(i => valor(i.c) !== "").length;
    $("#prog").style.width = (tot ? cont / tot * 100 : 0) + "%";
    $("#resumo").innerHTML = `<b>${cont}</b> de <b>${tot}</b> itens contados`;
  };
  const aplicarFiltro = () => {
    const f = norm($("#busca").value.trim());
    let visiveis = 0;
    $("#lista").querySelectorAll(".item").forEach(el => {
      const cont = el.classList.contains("contado");
      const ok = (!f || el.dataset.busca.includes(f)) && (filtro === "todos" || (filtro === "faltam" ? !cont : cont));
      el.style.display = ok ? "" : "none"; if (ok) visiveis++;
    });
    return visiveis;
  };
  const gravar = async (cod, txt) => {
    const v = String(txt).replace(",", ".").trim();
    if (v === "") delete c.qtd[cod];
    else {
      const n = Number(v); if (!isFinite(n) || n < 0) return false;
      c.qtd[cod] = { v: n, ts: agora(), mat: S.sessao.mat, nome: S.sessao.nome };
    }
    await salvarContagem(c); return true;
  };
  const ligar = () => {
    if (soLeitura) return;
    $("#lista").querySelectorAll(".item").forEach(el => {
      const inp = el.querySelector("input"), cod = el.dataset.c;
      let t;
      inp.oninput = () => {
        inp.value = inp.value.replace(/[^0-9.,]/g, "");
        el.classList.toggle("contado", inp.value !== ""); atualizarResumo();
        clearTimeout(t); t = setTimeout(() => gravar(cod, inp.value), 250);
      };
      inp.onblur = () => { clearTimeout(t); gravar(cod, inp.value); };
      inp.onfocus = () => inp.select();
      inp.onkeydown = e => { if (e.key === "Enter") { inp.blur(); const b = $("#busca"); if (b.value) { b.value = ""; aplicarFiltro(); } b.focus(); } };
      el.querySelectorAll("button[data-a]").forEach(b => b.onclick = async () => {
        let n = Number(String(inp.value).replace(",", ".")) || 0;
        n = b.dataset.a === "+" ? n + 1 : Math.max(0, n - 1);
        if (b.dataset.a === "-" && inp.value === "") n = 0;
        inp.value = String(n); el.classList.add("contado"); atualizarResumo(); await gravar(cod, inp.value);
      });
    });
  };
  $("#busca").oninput = aplicarFiltro;
  $("#busca").onkeydown = e => {
    if (e.key !== "Enter") return;
    const vis = [...$("#lista").querySelectorAll(".item")].filter(el => el.style.display !== "none");
    if (vis.length >= 1) vis[0].querySelector("input").focus();
  };
  document.querySelectorAll(".filtros button").forEach(b => b.onclick = () => {
    filtro = b.dataset.f; document.querySelectorAll(".filtros button").forEach(x => x.classList.toggle("ativo", x === b)); aplicarFiltro();
  });
  $("#voltar").onclick = telaCaminhoes;
  if (!soLeitura) {
    $("#btExtra").onclick = () => modal(`<h2 style="margin-top:0">Item fora da lista</h2>
      <label>Código do material</label><input id="exC" inputmode="numeric">
      <label>Descrição</label><input id="exT">
      <label>Quantidade encontrada</label><input id="exQ" inputmode="decimal">
      <div class="linha fim" style="margin-top:16px"><button class="b-sec" id="exV">Cancelar</button><button class="b-ok" id="exOk">Adicionar</button></div>`, () => {
      $("#exV").onclick = fecharModal;
      $("#exOk").onclick = async () => {
        const cod = $("#exC").value.trim(), t = $("#exT").value.trim(), q = $("#exQ").value;
        if (!cod) return aviso("Informe o código");
        if (todos().some(i => i.c === cod)) { fecharModal(); $("#busca").value = cod; aplicarFiltro(); return aviso("Esse código já está na lista"); }
        c.extras.push({ c: cod, t: t || "(sem descrição)", u: "" });
        if (q !== "" && !(await gravar(cod, q))) return aviso("Quantidade inválida");
        await salvarContagem(c); fecharModal(); desenhar(); aviso("Item adicionado");
      };
    });
    $("#btFim").onclick = async () => {
      document.activeElement && document.activeElement.blur();
      await new Promise(r => setTimeout(r, 50));
      const faltam = todos().filter(i => valor(i.c) === "");
      let r = 1;
      if (faltam.length) r = await confirmar("Ainda faltam itens", `<b>${faltam.length}</b> itens estão sem quantidade. O que deseja fazer?`,
        [{ t: "Voltar e contar", v: 0, cls: "b-sec" }, { t: "Registrar faltantes como 0", v: 2, cls: "b-alerta" }]);
      else r = await confirmar("Finalizar contagem?", "Depois de finalizada a contagem não poderá mais ser alterada.", [{ t: "Voltar", v: 0, cls: "b-sec" }, { t: "Finalizar", v: 1, cls: "b-ok" }]);
      if (!r) { if (faltam.length) { filtro = "faltam"; document.querySelector('.filtros button[data-f="faltam"]').click(); } return; }
      if (r === 2) for (const i of faltam) c.qtd[i.c] = { v: 0, ts: agora(), mat: S.sessao.mat, nome: S.sessao.nome, auto: true };
      c.status = "finalizada"; c.fim = agora(); c.finalizadoPor = { mat: S.sessao.mat, nome: S.sessao.nome };
      await salvarContagem(c);
      await confirmar("Contagem finalizada ✔", `${esc(c.truckId)} · ${todos().length} itens · ${fmtData(c.fim)}`, [{ t: "OK", v: 1, cls: "b-ok" }]);
      telaCaminhoes();
    };
  }
  desenhar();
}

/* ---------------- Histórico / exportação ---------------- */
async function telaHistorico(admin) {
  topo();
  let lista = await listarContagens();
  if (!admin) lista = lista.filter(c => c.usuario.mat === S.sessao.mat);
  $("#tela").innerHTML = `<div class="linha" style="justify-content:space-between">
      <h1>${admin ? "Todas as contagens" : "Minhas contagens"}</h1>
      <button class="b-sec b-peq" id="voltar">← Voltar</button></div>
    ${admin ? `<div class="cartao"><div class="linha">
      <label style="margin:0">De</label><input type="date" id="de" style="width:auto">
      <label style="margin:0">Até</label><input type="date" id="ate" style="width:auto">
      <button id="expTudo" class="b-ok">⬇ Exportar contagens (Excel)</button>
      <button id="expDif" class="b-alerta">⬇ Relatório de diferenças</button></div>
      <p class="suave pequeno" style="margin-bottom:0">O relatório de diferenças compara o físico contado com a quantidade da base SAP carregada no app (só o administrador vê).</p></div>` : ""}
    <table><thead><tr><th>Caminhão</th><th>Usuário</th><th>Início</th><th>Situação</th><th>Itens</th><th></th></tr></thead>
    <tbody>${lista.map(c => `<tr>
      <td><b>${esc(c.truckId)}</b><br><span class="suave pequeno">${esc(c.veiculo)}</span></td>
      <td>${esc(c.usuario.nome)}<br><span class="suave pequeno">${esc(c.usuario.mat)}</span></td>
      <td>${fmtData(c.inicio)}</td>
      <td>${c.status === "aberta" ? `<span class="selo andamento">Em andamento</span>` : `<span class="selo ok">Finalizada</span><br><span class="pequeno suave">${fmtData(c.fim)}</span>`}</td>
      <td>${Object.keys(c.qtd).length}/${c.itens.length + c.extras.length}</td>
      <td><div class="linha"><button class="b-sec b-peq" data-ver="${c.id}">Abrir</button>
        <button class="b-peq" data-exp="${c.id}">Excel</button>
        ${c.temFoto ? `<button class="b-sec b-peq" data-foto="${c.id}">Foto</button>` : ""}
        ${admin ? `<button class="b-perigo b-peq" data-del="${c.id}">Excluir</button>` : ""}</div></td></tr>`).join("")}</tbody></table>
    ${lista.length ? "" : `<div class="vazio-msg">Nenhuma contagem ainda.</div>`}`;
  $("#voltar").onclick = admin ? telaAdmin : telaCaminhoes;
  document.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => telaContagem(b.dataset.ver));
  document.querySelectorAll("[data-exp]").forEach(b => b.onclick = () => exportarExcel(lista.filter(c => c.id === b.dataset.exp), false));
  document.querySelectorAll("[data-foto]").forEach(b => b.onclick = async () => {
    const f = await DB.get("f:" + b.dataset.foto);
    modal(`<img class="foto-prev" style="max-height:70vh" src="${f}"><div class="linha fim"><a class="botao b-sec" download="foto-${b.dataset.foto}.jpg" href="${f}">Baixar</a><button id="fx">Fechar</button></div>`, () => $("#fx").onclick = fecharModal);
  });
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    if (!(await confirmar("Excluir contagem?", "Essa ação não pode ser desfeita.", [{ t: "Cancelar", v: 0, cls: "b-sec" }, { t: "Excluir", v: 1, cls: "b-perigo" }]))) return;
    await DB.del("c:" + b.dataset.del); await DB.del("f:" + b.dataset.del); telaHistorico(admin);
  });
  if (admin) {
    const periodo = () => {
      const de = $("#de").value, ate = $("#ate").value;
      return lista.filter(c => (!de || c.inicio.slice(0, 10) >= de) && (!ate || c.inicio.slice(0, 10) <= ate));
    };
    $("#expTudo").onclick = () => exportarExcel(periodo(), false);
    $("#expDif").onclick = () => exportarExcel(periodo().filter(c => c.status === "finalizada"), true);
  }
}
function linhasContagem(c, comSap) {
  const base = c.itens.map(i => ({ ...i, extra: false })).concat(c.extras.map(e => ({ c: e.c, t: e.t, u: e.u, q: 0, extra: true })));
  return base.map(i => {
    const r = c.qtd[i.c];
    const l = {
      "Depósito": c.dep, "Caminhão": c.truckId, "Veículo": c.veiculo, "Material": i.c, "Texto breve material": i.t, "UM": i.u,
      "Físico": r ? r.v : "", "Contado por": r ? `${r.nome} (${r.mat})` : "", "Data/hora do item": r ? fmtData(r.ts) : "",
      "Obs.": i.extra ? "Item fora da base" : (r && r.auto ? "Sem contagem (registrado 0)" : "")
    };
    if (comSap) {
      const sap = typeof i.q === "number" ? i.q : 0;
      l["Contábil (SAP)"] = sap; l["Desvio"] = (r ? r.v : 0) - sap;
      l["Situação"] = l["Desvio"] > 0 ? "Sobra" : l["Desvio"] < 0 ? "Falta" : "OK";
    }
    l["Responsável contagem"] = `${c.usuario.nome} (${c.usuario.mat})`; l["Início"] = fmtData(c.inicio); l["Fim"] = fmtData(c.fim);
    return l;
  });
}
function exportarExcel(lista, comSap) {
  if (!lista.length) return aviso("Nenhuma contagem para exportar");
  const wb = XLSX.utils.book_new();
  const resumo = lista.map(c => {
    const ls = linhasContagem(c, comSap);
    const r = { "Caminhão": c.truckId, "Depósito": c.dep, "Veículo": c.veiculo, "Modelo": c.modelo, "Local": c.local,
      "Responsável": `${c.usuario.nome} (${c.usuario.mat})`, "Início": fmtData(c.inicio), "Fim": fmtData(c.fim),
      "Situação": c.status === "aberta" ? "Em andamento" : "Finalizada", "Itens": ls.length, "Itens contados": Object.keys(c.qtd).length, "Foto": c.temFoto ? "Sim" : "Não" };
    if (comSap) { r["Itens com falta"] = ls.filter(l => l["Desvio"] < 0).length; r["Itens com sobra"] = ls.filter(l => l["Desvio"] > 0).length; }
    return r;
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumo), "Resumo");
  const todas = lista.flatMap(c => linhasContagem(c, comSap));
  const ws = XLSX.utils.json_to_sheet(todas);
  ws["!cols"] = Object.keys(todas[0] || {}).map(k => ({ wch: k === "Texto breve material" ? 45 : 16 }));
  XLSX.utils.book_append_sheet(wb, ws, comSap ? "Diferenças" : "Contagem");
  const d = new Date(), dt = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const nome = lista.length === 1 ? `${comSap ? "Diferencas" : "Contagem"}_${lista[0].truckId}_${dt}.xlsx` : `${comSap ? "Diferencas" : "Contagens"}_${dt}.xlsx`;
  XLSX.writeFile(wb, nome); aviso("Arquivo gerado: " + nome, 3000);
}

/* ---------------- Administração ---------------- */
function exigirAdmin() { if (!S.sessao || !S.sessao.admin) { rota(); return false; } return true; }
function telaAdmin() {
  if (!exigirAdmin()) return;
  $("#tela").innerHTML = `<div class="linha" style="justify-content:space-between"><h1>Administração</h1>
      <button class="b-sec b-peq" id="voltar">← Caminhões</button></div>
    <div class="menu-admin">
      <button id="aUsu">👤 Usuários</button>
      <button id="aCam">🚚 Caminhões e bases</button>
      <button id="aHist">📋 Contagens e relatórios</button>
      <button id="aBkp" class="b-sec">💾 Backup / transferir dados</button></div>
    ${DB.persistente() ? "" : `<p class="cartao" style="color:var(--perigo)">Atenção: este navegador não permitiu salvar dados de forma permanente. Os dados serão perdidos ao fechar.</p>`}`;
  $("#voltar").onclick = telaCaminhoes; $("#aUsu").onclick = telaUsuarios; $("#aCam").onclick = telaBases;
  $("#aHist").onclick = () => telaHistorico(true); $("#aBkp").onclick = telaBackup;
}
function telaUsuarios() {
  if (!exigirAdmin()) return;
  $("#tela").innerHTML = `<div class="linha" style="justify-content:space-between"><h1>Usuários</h1>
      <div class="linha"><button class="b-ok b-peq" id="novo">+ Novo usuário</button><button class="b-sec b-peq" id="voltar">← Voltar</button></div></div>
    <table><thead><tr><th>Matrícula</th><th>Nome</th><th>Perfil</th><th>Situação</th><th></th></tr></thead><tbody>
    ${S.usuarios.map((u, i) => `<tr><td><b>${esc(u.mat)}</b></td><td>${esc(u.nome)}</td><td>${u.admin ? "Administrador" : "Contador"}</td>
      <td>${u.ativo ? `<span class="selo ok">Ativo</span>` : `<span class="selo vazio">Bloqueado</span>`}</td>
      <td><div class="linha"><button class="b-sec b-peq" data-pin="${i}">Trocar PIN</button>
        ${u.mat === S.sessao.mat ? "" : `<button class="b-peq ${u.ativo ? "b-perigo" : "b-ok"}" data-blq="${i}">${u.ativo ? "Bloquear" : "Desbloquear"}</button>
        <button class="b-sec b-peq" data-adm="${i}">${u.admin ? "Tirar admin" : "Tornar admin"}</button>`}</div></td></tr>`).join("")}
    </tbody></table>`;
  $("#voltar").onclick = telaAdmin;
  $("#novo").onclick = () => modal(`<h2 style="margin-top:0">Novo usuário</h2>
    <label>Matrícula</label><input id="nMat" inputmode="numeric"><label>Nome</label><input id="nNome">
    <label>PIN inicial (mínimo 4 dígitos)</label><input id="nPin" inputmode="numeric">
    <label><input type="checkbox" id="nAdm" style="width:auto;min-height:0"> Administrador</label>
    <div class="linha fim" style="margin-top:16px"><button class="b-sec" id="nV">Cancelar</button><button class="b-ok" id="nOk">Salvar</button></div>`, () => {
    $("#nV").onclick = fecharModal;
    $("#nOk").onclick = async () => {
      const mat = $("#nMat").value.trim(), nome = $("#nNome").value.trim(), pin = $("#nPin").value;
      if (!mat || !nome) return aviso("Preencha matrícula e nome");
      if (S.usuarios.some(u => u.mat === mat)) return aviso("Essa matrícula já existe");
      if (pin.length < 4) return aviso("PIN muito curto");
      const sal = novoId();
      S.usuarios.push({ mat, nome, sal, hash: await hashPin(pin, sal), admin: $("#nAdm").checked, ativo: true, criado: agora() });
      await salvarUsuarios(); fecharModal(); telaUsuarios(); aviso("Usuário cadastrado");
    };
  });
  document.querySelectorAll("[data-blq]").forEach(b => b.onclick = async () => { const u = S.usuarios[b.dataset.blq]; u.ativo = !u.ativo; await salvarUsuarios(); telaUsuarios(); });
  document.querySelectorAll("[data-adm]").forEach(b => b.onclick = async () => { const u = S.usuarios[b.dataset.adm]; u.admin = !u.admin; await salvarUsuarios(); telaUsuarios(); });
  document.querySelectorAll("[data-pin]").forEach(b => b.onclick = () => {
    const u = S.usuarios[b.dataset.pin];
    modal(`<h2 style="margin-top:0">Novo PIN para ${esc(u.nome)}</h2><input id="pPin" inputmode="numeric" type="password">
      <div class="linha fim" style="margin-top:16px"><button class="b-sec" id="pV">Cancelar</button><button class="b-ok" id="pOk">Salvar</button></div>`, () => {
      $("#pV").onclick = fecharModal;
      $("#pOk").onclick = async () => {
        const pin = $("#pPin").value; if (pin.length < 4) return aviso("PIN muito curto");
        u.sal = novoId(); u.hash = await hashPin(pin, u.sal); await salvarUsuarios(); fecharModal(); aviso("PIN alterado");
      };
    });
  });
}
function telaBases() {
  if (!exigirAdmin()) return;
  $("#tela").innerHTML = `<div class="linha" style="justify-content:space-between"><h1>Caminhões e bases</h1>
      <div class="linha"><button class="b-sec b-peq" id="voltar">← Voltar</button></div></div>
    ${IMPORTAR_PLANILHA_ATIVO ? `<div class="cartao"><b>Atualizar ou adicionar bases pelo Excel do SAP (MB52)</b>
      <p class="suave pequeno">Selecione a planilha de inventário (aba "Base MB52") ou uma exportação da MB52 com as colunas
      Material, Texto breve material, Depósito, Utilização livre e Unid.medida básica. Pode ter vários depósitos no mesmo arquivo.
      Depósito que ainda não existe vira um caminhão novo.</p>
      <input type="file" id="arqBase" accept=".xlsx,.xls,.csv" hidden>
      <div class="linha"><button class="b-ok" id="btImp">⬆ Importar planilha</button><button class="b-sec" id="btNovo">+ Caminhão sem base</button></div></div>` : `<div class="linha" style="margin-bottom:14px"><button class="b-sec" id="btNovo">+ Novo caminhão</button></div>`}
    <table><thead><tr><th>Depósito</th><th>Veículo</th><th>Modelo / local</th><th>Itens</th><th>Base de</th><th></th></tr></thead><tbody>
    ${S.caminhoes.map((c, i) => `<tr style="${c.ativo === false ? "opacity:.5" : ""}"><td><b>${esc(c.id)}</b><br><span class="suave pequeno">SAP: ${esc(c.dep)}</span></td>
      <td>${esc(c.veiculo)}</td><td>${esc(c.modelo)}<br><span class="suave pequeno">${esc(c.local)}</span></td>
      <td>${c.itens.length}</td><td class="pequeno">${esc(c.baseData || "")}</td>
      <td><div class="linha"><button class="b-sec b-peq" data-ed="${i}">Editar</button><button class="b-sec b-peq" data-it="${i}">Itens</button></div></td></tr>`).join("")}
    </tbody></table>`;
  $("#voltar").onclick = telaAdmin;
  if (IMPORTAR_PLANILHA_ATIVO) {
    $("#btImp").onclick = () => $("#arqBase").click();
    $("#arqBase").onchange = e => e.target.files[0] && importarBase(e.target.files[0]);
  }
  $("#btNovo").onclick = () => editarCaminhao(null);
  document.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => editarCaminhao(S.caminhoes[b.dataset.ed]));
  document.querySelectorAll("[data-it]").forEach(b => b.onclick = () => {
    const c = S.caminhoes[b.dataset.it];
    modal(`<h2 style="margin-top:0">${esc(c.id)} · ${c.itens.length} itens</h2>
      <table><thead><tr><th>Material</th><th>Texto breve</th><th>UM</th><th>SAP</th></tr></thead><tbody>
      ${c.itens.map(i => `<tr><td>${esc(i.c)}</td><td>${esc(i.t)}</td><td>${esc(i.u)}</td><td>${esc(i.q ?? "")}</td></tr>`).join("")}</tbody></table>
      <div class="linha fim" style="margin-top:12px"><button id="fx">Fechar</button></div>`, () => $("#fx").onclick = fecharModal);
  });
}
function editarCaminhao(cam) {
  const n = !cam; cam = cam || { id: "", dep: "", veiculo: "", modelo: "", local: "", itens: [], ativo: true };
  modal(`<h2 style="margin-top:0">${n ? "Novo caminhão" : "Editar " + esc(cam.id)}</h2>
    <label>Depósito (código no SAP, ex.: LC36)</label><input id="eDep" value="${esc(cam.dep)}" ${n ? "" : "readonly"}>
    <label>Veículo (frota)</label><input id="eVei" value="${esc(cam.veiculo)}">
    <label>Modelo</label><input id="eMod" value="${esc(cam.modelo)}">
    <label>Local / setor</label><input id="eLoc" value="${esc(cam.local)}">
    <label><input type="checkbox" id="eAt" style="width:auto;min-height:0" ${cam.ativo !== false ? "checked" : ""}> Ativo (aparece para contagem)</label>
    <div class="linha fim" style="margin-top:16px"><button class="b-sec" id="eV">Cancelar</button><button class="b-ok" id="eOk">Salvar</button></div>`, () => {
    $("#eV").onclick = fecharModal;
    $("#eOk").onclick = async () => {
      if (n) {
        const dep = $("#eDep").value.trim().toUpperCase(); if (!dep) return aviso("Informe o depósito");
        if (S.caminhoes.some(c => c.id === depId(dep))) return aviso("Esse depósito já existe");
        cam.dep = dep; cam.id = depId(dep); S.caminhoes.push(cam);
      }
      cam.veiculo = $("#eVei").value.trim(); cam.modelo = $("#eMod").value.trim(); cam.local = $("#eLoc").value.trim(); cam.ativo = $("#eAt").checked;
      await salvarCaminhoes(); fecharModal(); telaBases(); aviso("Salvo");
    };
  });
}
async function importarBase(arquivo) {
  try {
    const wb = XLSX.read(await arquivo.arrayBuffer(), { type: "array" });
    const nomeAba = wb.SheetNames.find(n => /base|mb52/i.test(n)) || wb.SheetNames[0];
    const linhas = XLSX.utils.sheet_to_json(wb.Sheets[nomeAba], { header: 1, defval: "" });
    const hi = linhas.findIndex(r => r.some(v => norm(v) === "material"));
    if (hi < 0) return aviso("Não achei a coluna 'Material' na planilha", 4000);
    const cab = linhas[hi].map(norm);
    const col = (...nomes) => cab.findIndex(h => nomes.some(n => h.startsWith(n)));
    const cM = col("material"), cT = col("texto breve"), cD = col("deposito"), cQ = col("utilizacao livre", "utiliz. livre", "utiliz.livre"), cU = col("unid.medida", "unid. medida", "umb", "unidade");
    if (cD < 0) return aviso("Não achei a coluna 'Depósito' na planilha", 4000);
    const grupos = {};
    for (const r of linhas.slice(hi + 1)) {
      const cod = String(r[cM] ?? "").trim().replace(/\.0$/, ""); const dep = String(r[cD] ?? "").trim();
      if (!cod || !dep || cod === "---") continue;
      const g = grupos[dep] = grupos[dep] || [];
      if (g.some(i => i.c === cod)) continue;
      const q = Number(r[cQ]);
      g.push({ c: cod, t: String(r[cT] ?? "").trim(), u: cU >= 0 ? String(r[cU] ?? "").trim() : "", q: isFinite(q) ? q : null });
    }
    const deps = Object.keys(grupos);
    if (!deps.length) return aviso("Nenhum item encontrado na planilha", 4000);
    const resumo = deps.map(d => { const ex = S.caminhoes.find(c => c.id === depId(d)); return `<li><b>${esc(d)}</b>: ${grupos[d].length} itens ${ex ? `(substitui ${ex.itens.length} itens atuais)` : "<b>(caminhão novo)</b>"}</li>`; }).join("");
    const ok = await confirmar("Importar bases", `Arquivo: ${esc(arquivo.name)}<ul>${resumo}</ul>As contagens já feitas não mudam.`, [{ t: "Cancelar", v: 0, cls: "b-sec" }, { t: "Importar", v: 1, cls: "b-ok" }]);
    if (!ok) return;
    const hoje = new Date().toISOString().slice(0, 10);
    for (const d of deps) {
      let c = S.caminhoes.find(x => x.id === depId(d));
      if (!c) { c = { id: depId(d), dep: d, veiculo: "", modelo: "", local: "", ativo: true, itens: [] }; S.caminhoes.push(c); }
      c.dep = d; c.itens = grupos[d]; c.baseData = hoje;
    }
    await salvarCaminhoes(); telaBases(); aviso("Bases atualizadas", 3000);
  } catch (e) { console.error(e); aviso("Não consegui ler o arquivo: " + e.message, 4000); }
}
function telaBackup() {
  if (!exigirAdmin()) return;
  $("#tela").innerHTML = `<div class="linha" style="justify-content:space-between"><h1>Backup / transferir dados</h1>
      <button class="b-sec b-peq" id="voltar">← Voltar</button></div>
    <div class="cartao"><b>Salvar cópia de segurança</b><p class="suave pequeno">Gera um arquivo com usuários, caminhões, bases e contagens (com fotos).
      Use também para levar o cadastro de usuários e bases para outro tablet.</p>
      <div class="linha"><button class="b-ok" id="bk1">⬇ Backup completo</button><button class="b-sec" id="bk2">⬇ Só usuários e bases (para outro tablet)</button></div></div>
    <div class="cartao"><b>Restaurar / receber dados</b><p class="suave pequeno">Junta o arquivo com o que já existe neste tablet (não apaga contagens daqui).</p>
      <input type="file" id="arqBk" accept=".json" hidden><button id="bkR">⬆ Abrir arquivo de backup</button></div>`;
  $("#voltar").onclick = telaAdmin;
  const baixar = async soCadastro => {
    const dados = { app: "contagem-estoque", versao: 1, gerado: agora(), usuarios: S.usuarios, caminhoes: S.caminhoes, contagens: [], fotos: {} };
    if (!soCadastro) { dados.contagens = await listarContagens(); for (const c of dados.contagens) if (c.temFoto) dados.fotos[c.id] = await DB.get("f:" + c.id); }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(dados)], { type: "application/json" }));
    a.download = `${soCadastro ? "cadastro" : "backup"}-contagem-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  };
  $("#bk1").onclick = () => baixar(false); $("#bk2").onclick = () => baixar(true);
  $("#bkR").onclick = () => $("#arqBk").click();
  $("#arqBk").onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (d.app !== "contagem-estoque") return aviso("Arquivo não reconhecido");
      for (const u of d.usuarios || []) { const i = S.usuarios.findIndex(x => x.mat === u.mat); if (i >= 0) S.usuarios[i] = u; else S.usuarios.push(u); }
      for (const c of d.caminhoes || []) { const i = S.caminhoes.findIndex(x => x.id === c.id); if (i >= 0) S.caminhoes[i] = c; else S.caminhoes.push(c); }
      for (const c of d.contagens || []) { const ex = await DB.get("c:" + c.id); if (!ex || (ex.status === "aberta" && c.status === "finalizada")) await DB.set("c:" + c.id, c); }
      for (const id in d.fotos || {}) if (d.fotos[id]) await DB.set("f:" + id, d.fotos[id]);
      await salvarUsuarios(); await salvarCaminhoes();
      aviso(`Recebido: ${(d.usuarios || []).length} usuários, ${(d.caminhoes || []).length} caminhões, ${(d.contagens || []).length} contagens`, 4000);
    } catch (err) { aviso("Arquivo inválido"); }
  };
}

window.addEventListener("load", iniciar);
