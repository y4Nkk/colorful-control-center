const memoryChips = [15, 49, 83, 117, 151, 185];
const contacts = Array.from({ length: 24 }, (_, index) => index);

function MemoryStick({ back }: { back?: boolean }) {
  return <g data-memory-module transform={back ? "matrix(.99 -.17 .18 .96 35 111)" : "matrix(.99 -.17 .18 .96 47 76)"}>
    <rect x="1" y="6" width="220" height="48" rx="5" fill="var(--ccc-hardware-art-chip)" />
    <rect width="219" height="47" rx="5" fill={back
      ? "color-mix(in srgb, var(--ccc-series-from) 84%, var(--ccc-hardware-art-metal))"
      : "color-mix(in srgb, var(--ccc-series-from) 55%, var(--ccc-hardware-art-metal))"} />
    <path d="M5 5h208" fill="none" stroke="var(--ccc-hardware-art-highlight)" opacity=".42" />
    <g data-memory-chips>
      {memoryChips.map(x => <rect key={x} x={x} y="13" width="25" height="20" rx="2.6" fill="var(--ccc-hardware-art-chip)" />)}
    </g>
    {contacts.map(index => <rect key={index} x={7 + index * 8.8} y="44" width="4.2" height="8" rx="1"
      fill="var(--ccc-hardware-art-gold)" />)}
    <path d="M119 53v-7h9v7Z" fill="var(--ccc-hardware-art-chip)" />
  </g>;
}

export function MemoryArtwork() {
  return <g data-memory-stack>
    <MemoryStick back />
    <MemoryStick />
  </g>;
}

export function StorageArtwork() {
  return <g data-m2-drive transform="matrix(1 -.11 .13 .94 36 69)">
    <path d="M4 5h213v59h-13v-7h-7v7H4V42C17 39 17 26 4 23Z" fill="var(--ccc-storage-ring)" opacity=".56" />
    <path d="M1 0h216v55h-13v-7h-7v7H1V36C14 34 14 21 1 19Z" fill="var(--ccc-hardware-art-board-light)" />
    <path d="M7 3h205" stroke="var(--ccc-hardware-art-highlight)" strokeWidth="1" opacity=".55" />
    <circle cx="9" cy="9" r="2" fill="var(--ccc-hardware-art-gold)" />
    <circle cx="8" cy="47" r="2" fill="var(--ccc-hardware-art-gold)" />
    {[33, 80, 127, 171].map((x, index) => <rect key={x} x={x} y="12"
      width={index === 3 ? 22 : 35} height="30" rx="4" fill="var(--ccc-hardware-art-chip)" />)}
    {Array.from({ length: 8 }, (_, index) => <rect key={index} x="204" y={4 + index * 5.5}
      width="13" height="2.7" rx=".7" fill="var(--ccc-hardware-art-gold)" />)}
  </g>;
}
