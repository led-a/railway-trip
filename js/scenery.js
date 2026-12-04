export class Scenery {
  constructor() {
    this.root = document.getElementById("scenery");
    this.farLayer = document.getElementById("far-layer");
    this.nearLayer = document.getElementById("near-layer");
    this.polesLayer = document.getElementById("poles");
    this.farItems = [];
    this.nearItems = [];
    this.poles = [];
    this.currentTheme = "urban";
    this.initElements();
  }
  initElements() {
    for (let i = 0; i < 12; i++) {
      const el = document.createElement("div");
      el.className = "far-item";
      const x = i * 75;
      const width = 45 + (i % 3) * 18;
      const height = 75 + ((i * 29) % 70);
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
      el.style.left = `${x}px`;
      this.farLayer.appendChild(el);
      this.farItems.push({ el, x });
    }
    for (let i = 0; i < 10; i++) {
      const el = document.createElement("div");
      el.className = "near-item";
      const x = i * 95;
      const width = 50 + (i % 4) * 15;
      const height = 45 + ((i * 37) % 65);
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
      el.style.left = `${x}px`;
      this.nearLayer.appendChild(el);
      this.nearItems.push({ el, x });
    }
    for (let i = 0; i < 3; i++) {
      const el = document.createElement("div");
      el.className = "pole";
      const x = i * 280;
      el.style.left = `${x}px`;
      this.polesLayer.appendChild(el);
      this.poles.push({ el, x });
    }
  }
  setTheme(theme) {
    if (this.currentTheme === theme) {
      return;
    }
    this.root.classList.remove(`theme-${this.currentTheme}`);
    this.root.classList.add(`theme-${theme}`);
    this.currentTheme = theme;
  }
  update(speed, deltaTime, theme) {
    this.setTheme(theme);
    if (speed <= 0) {
      return;
    }
    const baseVelocity = speed * 3.8 * deltaTime;
    this.farItems.forEach((item) => {
      item.x -= baseVelocity * 0.25;
      if (item.x < -100) {
        item.x += 900;
      }
      item.el.style.left = `${item.x}px`;
    });
    this.nearItems.forEach((item) => {
      item.x -= baseVelocity * 0.65;
      if (item.x < -100) {
        item.x += 950;
      }
      item.el.style.left = `${item.x}px`;
    });
    this.poles.forEach((pole) => {
      pole.x -= baseVelocity * 1.4;
      if (pole.x < -40) {
        pole.x += 840;
      }
      pole.el.style.left = `${pole.x}px`;
    });
  }
}