export function createPortablePointer(load = () => import('@nut-tree-fork/nut-js')) {
  let module;
  let closed = false;
  async function backend() {
    if (closed) throw new Error('SystemCursor is closed');
    module ??= load().then(value => value.default ?? value).catch(error => {
      if (error.code === 'ERR_MODULE_NOT_FOUND' && error.message.includes("'@nut-tree-fork/nut-js'")) {
        throw new Error('Install @nut-tree-fork/nut-js for desktop input on this platform, or pass a pointer adapter', {
          cause: error,
        });
      }
      throw error;
    });
    return module;
  }

  const position = async () => {
    const { mouse } = await backend();
    const { x, y } = await mouse.getPosition();
    return [x, y];
  };
  const size = async () => {
    const { screen } = await backend();
    return Promise.all([screen.width(), screen.height()]);
  };
  return {
    position,
    size,
    async move(x, y) {
      const { mouse, Point } = await backend();
      await mouse.setPosition(new Point(Math.round(x), Math.round(y)));
    },
    async down(button) {
      const { mouse, Button } = await backend();
      await mouse.pressButton(Button[button.toUpperCase()]);
    },
    async up(button) {
      const { mouse, Button } = await backend();
      await mouse.releaseButton(Button[button.toUpperCase()]);
    },
    async scroll(x, y) {
      const { mouse } = await backend();
      const horizontal = Math.round(Math.abs(x) / 120);
      const vertical = Math.round(Math.abs(y) / 120);
      if (horizontal) await mouse[x < 0 ? 'scrollLeft' : 'scrollRight'](horizontal);
      if (vertical) await mouse[y < 0 ? 'scrollUp' : 'scrollDown'](vertical);
    },
    async atPrimaryCorner() {
      const [point, bounds] = await Promise.all([position(), size()]);
      return point.every((value, axis) => value === 0 || value === bounds[axis] - 1);
    },
    close() {
      closed = true;
    },
  };
}
