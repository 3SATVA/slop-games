export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set();
    this.lookX = 0;
    this.lookY = 0;
    this.mouseDown = false;
    this.mousePressed = false;
    this.rightPressed = false;
    this.wheel = 0;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      if (e.code === 'F1' || (document.pointerLockElement && ['Space', 'KeyR', 'KeyB'].includes(e.code))) {
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.mouseDown = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement) {
        this.lookX += e.movementX;
        this.lookY += e.movementY;
      }
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        this.mouseDown = true;
        this.mousePressed = true;
      }
      if (e.button === 2) this.rightPressed = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    window.addEventListener('wheel', (e) => {
      this.wheel += Math.sign(e.deltaY);
      if (document.pointerLockElement) e.preventDefault();
    }, { passive: false });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  key(code) {
    return this.down.has(code);
  }

  keyPressed(code) {
    return this.pressed.has(code);
  }

  endFrame() {
    this.pressed.clear();
    this.mousePressed = false;
    this.rightPressed = false;
    this.lookX = 0;
    this.lookY = 0;
    this.wheel = 0;
  }
}
