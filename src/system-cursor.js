import { Cursor } from './cursor.js';
import { WindowsPointer } from './windows-pointer.js';

export class SystemCursor extends Cursor {
  constructor({ adapter } = {}) {
    super(adapter ?? new WindowsPointer());
  }

  close() {
    return this.enqueue(() => this.pointer.close?.());
  }
}
