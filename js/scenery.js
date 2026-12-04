export class Scenery {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    this.pole = document.createElement("div");
    this.pole.className = "pole";
    this.container.appendChild(this.pole);
    this.polePosition = 750;
  }
  update(speed, deltaTime) {
    if (speed <= 0) {
      return;
    }
    this.polePosition -= speed * 5 * deltaTime;
    if (this.polePosition < -50) {
      this.polePosition = 750;
    }
    this.pole.style.left = `${this.polePosition}px`;
  }
}