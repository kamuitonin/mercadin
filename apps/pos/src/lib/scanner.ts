export interface KeyEventLike {
  key: string;
  code: string;
  keyCode: number;
  shiftKey?: boolean;
}

export function isEnterKeyEvent(
  e: Pick<KeyEventLike, 'key' | 'code' | 'keyCode'>,
): boolean {
  return (
    e.key === 'Enter' ||
    e.key === 'NumpadEnter' ||
    e.code === 'Enter' ||
    e.code === 'NumpadEnter' ||
    e.keyCode === 13
  );
}

export function extractPrintableChar(e: KeyEventLike): string | null {
  if (e.key && e.key.length === 1) {
    return e.key;
  }

  const code = e.code;
  if (code) {
    if (code.startsWith('Digit') && code.length === 6) {
      return code[5];
    }
    if (code.startsWith('Numpad') && code.length === 7) {
      const ch = code[6];
      if (ch >= '0' && ch <= '9') return ch;
    }
    if (code.startsWith('Key') && code.length === 4) {
      const letter = code[3];
      return e.shiftKey ? letter.toUpperCase() : letter.toLowerCase();
    }
    if (code === 'Minus' || code === 'NumpadSubtract') return '-';
    if (code === 'Period' || code === 'NumpadDecimal') return '.';
    if (code === 'Slash' || code === 'NumpadDivide') return '/';
    if (code === 'Space') return ' ';
  }

  const kc = e.keyCode;
  if (kc >= 48 && kc <= 57) {
    return String.fromCharCode(kc);
  }
  if (kc >= 96 && kc <= 105) {
    return String.fromCharCode(kc - 48);
  }
  if (kc >= 65 && kc <= 90) {
    const letter = String.fromCharCode(kc);
    return e.shiftKey ? letter : letter.toLowerCase();
  }

  return null;
}

export function isTouchDevice(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)').matches)
  );
}
