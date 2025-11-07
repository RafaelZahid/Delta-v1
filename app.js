import { renderMain } from "./components/panels.js";

const state = {
  route: "robot",
  serial: {
    port: null,
    writer: null,
    reader: null,
    connected: false,
    availablePorts: []
  },
  beltOn: false,
  esp: {
    url: "",
    connected: false
  },
  metrics: { cycles: 0, uph: 0, efficiency: 0 },
  logs: []
};

const qs = (sel, el = document) => el.querySelector(sel);
const qsa = (sel, el = document) => [...el.querySelectorAll(sel)];

function setRoute(route){
  state.route = route;
  window.location.hash = route;
  updateMenuActive();
  render();
}

function updateMenuActive(){
  qsa(".menu-item").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.route === state.route);
  });
}

function render(){
  const container = qs("#content");
  renderMain(container, state, {
    onSetEspUrl: (url) => {
      state.esp.url = url.trim();
      state.esp.connected = !!state.esp.url;
      updateStatusDots();
      render();
    },
    onToggleBelt: () => {
      state.beltOn = !state.beltOn;
      updateStatusDots();
      updateTopbarButtons();
      serialSend(state.beltOn ? "BELT_ON\n" : "BELT_OFF\n", "Sistema");
    },
    onHome: () => serialSend("HOME\n", "Sistema"),
    onMove: (j1, j2, j3) => serialSend(`MOVE ${j1} ${j2} ${j3}\n`, "Movimiento"),
    onGrip: (open) => serialSend(open ? "GRIP_OPEN\n" : "GRIP_CLOSE\n", "Pinza"),
    onSaveConfig: (cfg) => {
      localStorage.setItem("delta_config", JSON.stringify(cfg));
      alert("Configuración guardada.");
    },
    onSerialRefresh: serialRefresh,
    onSerialConnect: (index, baud) => serialConnectWith(index, baud),
    onArmChange: (idx, deg) => serialSend(`JOINT ${idx} ${deg}\n`, "Brazo"),
    onRail: (cmd) => serialSend(`RAIL_${cmd.toUpperCase()}\n`, "Riel"),
    onBeltCmd: (cmd) => {
      const map = { avanzar: "BELT_ON", retroceder: "BELT_REV", parar: "BELT_OFF" };
      const code = map[cmd] || "BELT_OFF";
      state.beltOn = code === "BELT_ON";
      updateTopbarButtons(); updateStatusDots();
      serialSend(`${code}\n`, "Banda");
    },
    onCycle: (cmd) => {
      const map = { iniciar: "CYCLE_START", pausa: "CYCLE_PAUSE", paro: "CYCLE_STOP" };
      serialSend(`${map[cmd]}\n`, "Ciclo");
      if (cmd === "iniciar") state.metrics.efficiency = 98;
      if (cmd === "pausa") state.metrics.efficiency = 0;
      if (cmd === "paro") { state.metrics.efficiency = 0; state.metrics.uph = 0; }
      render();
    }
  });
  updateTopbarButtons();
  updateStatusDots();
}

function updateTopbarButtons(){
  const beltBtn = qs("#toggle-belt");
  beltBtn.textContent = `Banda: ${state.beltOn ? "On" : "Off"}`;
  beltBtn.classList.toggle("primary", state.beltOn);
}

function updateStatusDots(){
  const s = qs(".dot-serial");
  const e = qs(".dot-esp");
  const b = qs(".dot-belt");
  s && s.classList.toggle("connected", !!state.serial.connected);
  e && e.classList.toggle("connected", !!state.esp.connected);
  b && b.classList.toggle("on", !!state.beltOn);
}

async function serialConnect(){
  if (!(("serial" in navigator))) {
    alert("Tu navegador no soporta Web Serial API. Usa Chrome, Edge o navegadores compatibles.");
    return;
  }
  try{
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    state.serial.port = port;
    state.serial.connected = true;
    state.serial.writer = port.writable?.getWriter?.();
    window.__delta_writer = state.serial.writer;
    state.serial.reader = port.readable?.getReader?.();
    updateStatusDots();
    (async () => {
      try{
        while (true) {
          const { value, done } = await state.serial.reader.read();
          if (done) break;
          if (value) {
            const msg = new TextDecoder().decode(value);
            console.log("[SERIAL]", msg);
            state.logs.unshift({ t: new Date().toLocaleTimeString(), src: "Arduino", msg });
          }
        }
      } catch(e){ /* ignore */ }
    })();
  } catch(err){
    console.error(err);
    alert("No fue posible conectar al puerto serial.");
  }
}

async function serialConnectWith(index = -1, baud = 115200){
  try{
    let port = state.serial.availablePorts[index];
    if (!port) port = await navigator.serial.requestPort();
    await port.open({ baudRate: Number(baud) || 115200 });
    state.serial.port = port;
    state.serial.connected = true;
    state.serial.writer = port.writable?.getWriter?.();
    window.__delta_writer = state.serial.writer;
    state.serial.reader = port.readable?.getReader?.();
    updateStatusDots();
  } catch(err){
    console.error(err);
    alert("No fue posible conectar al puerto serial.");
  }
}

async function serialRefresh(){
  if (!("serial" in navigator)) { alert("Web Serial no disponible."); return; }
  const ports = await navigator.serial.getPorts();
  state.serial.availablePorts = ports;
  render();
}

async function serialSend(line, src = "UI"){
  try{
    if (state.serial.writer){
      await state.serial.writer.write(new TextEncoder().encode(line));
      state.logs.unshift({ t: new Date().toLocaleTimeString(), src, msg: line.trim() });
      if (state.logs.length > 50) state.logs.pop();
    } else {
      state.logs.unshift({ t: new Date().toLocaleTimeString(), src, msg: `(no serial) ${line.trim()}` });
      if (state.logs.length > 50) state.logs.pop();
    }
  } catch(e){
    console.warn("Error enviando por serial:", e);
  }
}

function setupNav(){
  qsa(".menu-item").forEach(btn => {
    btn.addEventListener("click", () => setRoute(btn.dataset.route));
  });
  window.addEventListener("hashchange", () => {
    const r = window.location.hash.replace("#", "");
    if (r) { state.route = r; updateMenuActive(); render(); }
  });
}

function setupTopbar(){
  qs("#connect-serial").addEventListener("click", serialConnect);
  qs("#home").addEventListener("click", () => serialSend("HOME\n", "Sistema"));
  qs("#toggle-belt").addEventListener("click", () => {
    state.beltOn = !state.beltOn;
    updateTopbarButtons();
    updateStatusDots();
    serialSend(state.beltOn ? "BELT_ON\n" : "BELT_OFF\n", "Banda");
  });
  qs("#goto-config").addEventListener("click", () => setRoute("config"));
}

(function init(){
  // Restore route
  const r = window.location.hash.replace("#","") || "robot";
  state.route = r;
  setupNav();
  setupTopbar();
  updateMenuActive();
  // simple metrics ticker
  setInterval(() => {
    if (state.beltOn) {
      state.metrics.cycles += 1;
      state.metrics.uph = Math.min(3600, Math.round(state.metrics.cycles * 3.6));
      state.metrics.efficiency = Math.min(100, 90 + Math.round(Math.random()*10));
      if (state.route === "robot") render();
    }
  }, 1000);
  render();
})();