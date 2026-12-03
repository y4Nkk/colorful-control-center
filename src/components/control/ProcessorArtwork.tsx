const contacts = Array.from({ length: 11 }, (_, index) => index);

export function ProcessorArtwork({ metal }: { metal: string }) {
  return <g data-package="stacked">
    <path d="M24 113 126 67 276 106v11l-99 51L24 124Z" fill="var(--ccc-hardware-art-edge)" />
    <path d="m24 113 102-46 150 39-99 51Z" fill="var(--ccc-hardware-art-board)" />
    <path d="m24 113 153 44 99-51" stroke="var(--ccc-hardware-art-highlight)" strokeWidth="2" fill="none" opacity=".55" />
    {contacts.map(index => <rect key={index} x={33 + index * 10} y="112" width="5.5" height="5.5" rx="1"
      transform="matrix(1 .28 -.53 .86 63 6)" fill="var(--ccc-hardware-art-gold)" />)}
    <path d="M76 92 137 63 247 90v13l-69 36-102-33Z" fill="var(--ccc-hardware-art-metal-shade)" />
    <path d="m76 92 61-29 110 27-69 35Z" fill="var(--ccc-hardware-art-metal)" />
    <path d="M101 71 151 47 227 66v12l-51 27-75-23Z" fill="var(--ccc-hardware-art-metal-shade)" />
    <path d="m101 71 50-24 76 19-51 27Z" fill={`url(#${metal})`} />
    <path d="m101 71 75 22 51-27M124 70l29-13 55 14" stroke="var(--ccc-hardware-art-highlight)" strokeWidth="1.5" fill="none" />
    <path d="m126 69 36-17 39 12-31 17Z" fill="var(--ccc-hardware-art-engraving)" opacity=".35" />
  </g>;
}
