// Original, stylized class silhouettes. These are identifiers, not livery replicas.
function machine(c) {
  const proto = ['GTP', 'LMP2', 'P3'].includes(c.cls);
  const top = proto
    ? 'M64 80 Q115 72 154 71 Q193 37 227 40 L259 44 L320 69 L390 67 L446 79 458 108 39 108Z'
    : 'M38 92 L57 73 156 61 Q202 27 256 25 L319 27 Q348 31 393 61 L444 69 455 100 31 103Z';
  const glass = proto
    ? 'M168 70 Q201 38 232 44 L254 48 269 68Z'
    : 'M169 61 Q211 28 257 29 L306 31 334 58Z';
  return `<svg viewBox="0 0 500 160" preserveAspectRatio="xMidYMid meet">
    <defs>
      <linearGradient id="paint" x1="0" x2=".18" y2="1"><stop stop-color="#899398"/><stop offset=".46" stop-color="#edf1f5"/><stop offset=".62" stop-color="#858f98"/><stop offset="1" stop-color="#343d45"/></linearGradient>
      <linearGradient id="g" x2="1" y2=".4"><stop stop-color="#658191"/><stop offset=".54" stop-color="#14202b"/><stop offset="1" stop-color="#33404b"/></linearGradient>
      <g id="tyre"><circle r="36" fill="#111419"/><circle r="33" fill="#090c10" stroke="#252b32" stroke-width="2"/>
      <circle r="30" fill="none" stroke="#9cadb6" stroke-dasharray="12 7 4 66" stroke-width="1.8"/>
      <circle r="24.5" stroke="#67727a" stroke-width="2" fill="#131920"/><circle r="17" fill="#343c42"/><path d="M12 -11q9 11 0 22" fill="none" stroke="#eca642" stroke-width="5"/>
      ${Array.from({ length: 10 }, (_, i) => `<path transform="rotate(${i * 36})" fill="#78828b" d="M-3 0 L-2 -23 H0 L2 -8 3 0Z"/>`).join('')}
      <circle r="6" fill="#171e25" stroke="#abb5bb"/><circle r="2.4" fill="#dde5eb"/></g>
    </defs>
    <ellipse cx="249" cy="139" rx="232" ry="7" fill="#05080b" opacity=".8"/>
    <g transform="translate(0,3)">
      <path fill="#0a1017" d="M365 27h105v7H365zM405 35l-9 44h21l-3-44"/>
      <path fill="#87919a" d="M398 23l64-2v23h-35z"/><path fill="#202932" d="M400 24l60-2v19h-32z"/>
      <path fill="#ff8a33" d="M403 25h57v3h-54z"/>
      <path fill="url(#paint)" d="${top}"/><path fill="url(#g)" stroke="#0b0e13" stroke-width="4" d="${glass}"/>
      <path fill="#080f16" d="${proto ? 'M217 45l-5 26h6l4-26M241 40l45 2 97 21-54 2Z' : 'M248 28l-8 32h8l7-32M310 33l27 24h41L345 39Z'}"/>
      <path fill="url(#paint)" d="M24 90 Q38 71 81 66 Q113 57 139 65 L194 74 L314 70 L368 59 Q409 57 452 71 L460 92 450 116 432 125 24 125Z"/>
      <path fill="#0e151c" d="M17 119h152l85-17 63-38 59-4-23 65h-178l-9 4H12zM407 123l11-48 43 17-8 24-24 10Z"/>
      <path fill="#ff8a33" d="M25 114l97-31 63 8 89-5 64-26 43-2-63 41-149 19H25Z"/>
      <path fill="#283039" d="M150 104l140-13 31-11-29 22-133 13Z"/>
      <path fill="#dde2e7" d="M140 122l184-9 18-19-14 28z"/>
      <path fill="#080e14" d="M61 74l24 5-44 10-12-2zM23 95h44l-8 19-34-3zM313 81l43-13-29 35h-25zM422 68l31 7 5 12-25-6z"/>
      <path fill="#fff7b6" d="M39 85l20-9 12 3z"/><path fill="#ff5648" d="M432 73l21 3 2 4-21-4z"/>
      <path stroke="#101a21" stroke-width="1.4" fill="none" d="M174 64l5 40 8 10 85-8 21-45M168 61l-3 9 23-5"/>
      <path fill="#121920" d="M169 64l11-10 17 3-2 6-11-2-8 5zM257 69h18v3h-18z"/>
      <path fill="#f7f8f9" d="M196 70h55v38h-55z"/><path fill="#141822" d="M196 70h55v7h-55z"/>
      <text x="223" y="104" text-anchor="middle" font-family="Barlow,Arial" font-size="33" font-style="italic" font-weight="bold" fill="#10151b">${c.n}</text>
      <path d="M61 117q-2-57 43-57t44 58M340 120q-2-61 43-61t44 58" stroke="#242c34" stroke-width="3" fill="#090e14"/>
      <path fill="#ff7416" d="M72 62l55-6 11 5-50 4zM398 59l33 5 11 5-30-4zM431 109h21l-3 5h-19z"/>
      <use href="#tyre" x="105" y="101"/><use href="#tyre" x="383" y="101"/>
    </g></svg>`;
}
