// Tarama örneği (tests/ekran-para.test.ts): şablonda sayıya bitişik "TL" bulunur
export default function TlSablon({ n }: { n: number }) {
  return <span>{`${n}TL`}</span>;
}
