/**
 * Serverless DOM Polyfill for Node.js environments (Vercel Serverless / AWS Lambda).
 * Prevents "ReferenceError: DOMMatrix is not defined" when libraries like pdfjs-dist / pdf-parse
 * are executed without browser window APIs or native @napi-rs/canvas bindings.
 */

class DOMMatrixPolyfill {
  a = 1;
  b = 0;
  c = 0;
  d = 1;
  e = 0;
  f = 0;
  m11 = 1;
  m12 = 0;
  m13 = 0;
  m14 = 0;
  m21 = 0;
  m22 = 1;
  m23 = 0;
  m24 = 0;
  m31 = 0;
  m32 = 0;
  m33 = 1;
  m34 = 0;
  m41 = 0;
  m42 = 0;
  m43 = 0;
  m44 = 1;
  is2D = true;
  isIdentity = true;

  constructor(init?: any) {
    if (Array.isArray(init) && init.length >= 6) {
      this.a = this.m11 = Number(init[0]) || 1;
      this.b = this.m12 = Number(init[1]) || 0;
      this.c = this.m21 = Number(init[2]) || 0;
      this.d = this.m22 = Number(init[3]) || 1;
      this.e = this.m41 = Number(init[4]) || 0;
      this.f = this.m42 = Number(init[5]) || 0;
    } else if (typeof init === 'object' && init !== null) {
      this.a = init.a ?? 1;
      this.b = init.b ?? 0;
      this.c = init.c ?? 0;
      this.d = init.d ?? 1;
      this.e = init.e ?? 0;
      this.f = init.f ?? 0;
    }
  }

  translate(_tx = 0, _ty = 0) {
    return new DOMMatrixPolyfill(this);
  }

  scale(_scaleX = 1, _scaleY = _scaleX) {
    return new DOMMatrixPolyfill(this);
  }

  rotate() {
    return new DOMMatrixPolyfill(this);
  }

  multiply(_other?: any) {
    return new DOMMatrixPolyfill(this);
  }

  multiplySelf(_other?: any) {
    return this;
  }

  preMultiplySelf(_other?: any) {
    return this;
  }

  invertSelf() {
    return this;
  }

  inverse() {
    return new DOMMatrixPolyfill(this);
  }

  transformPoint(point: any) {
    return point;
  }
}

class ImageDataPolyfill {
  width: number;
  height: number;
  data: Uint8ClampedArray;

  constructor(w = 0, h = 0) {
    this.width = w;
    this.height = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }
}

class Path2DPolyfill {
  addPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  arc() {}
  arcTo() {}
  ellipse() {}
  rect() {}
}

const g = globalThis as any;

if (typeof g.DOMMatrix === 'undefined') {
  g.DOMMatrix = DOMMatrixPolyfill;
}
if (typeof g.ImageData === 'undefined') {
  g.ImageData = ImageDataPolyfill;
}
if (typeof g.Path2D === 'undefined') {
  g.Path2D = Path2DPolyfill;
}

export { DOMMatrixPolyfill, ImageDataPolyfill, Path2DPolyfill };
