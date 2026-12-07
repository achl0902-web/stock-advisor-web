// 증여하지 않았다는 가정: 증여 당시 내보낸 주식을 계속 보유했다고 보고
// 이후 종가로 재평가한다. 원본 거래내역·현재 계좌 잔고는 절대 변경하지 않는다.
// 증여 설명은 비공개 거래이력의 events에서만 읽는다(웹 소스에 개인 수량을 넣지 않는다).

export function giftEvents(worth, keys) {
  if (!worth?.events) return [];
  return keys.flatMap(account => (worth.events[account] || []).flatMap(event => {
    if (!event?.d || !/증여/.test(event.label || "")) return [];
    // 새 이력은 구조화된 gifts를 쓸 수 있고, 기존 설명도 그대로 읽는다.
    const typed = Array.isArray(event.gifts) ? event.gifts : null;
    const rows = typed || [...String(event.label).matchAll(/증여\s+([A-Z][A-Z0-9.-]*)\s+([\d,]+)\s*주/gi)]
      .map(m => ({ sym: m[1], qty: Number(m[2].replaceAll(",", "")) }));
    return rows.filter(x => typeof x.sym === "string" && Number.isFinite(+x.qty) && +x.qty > 0)
      .map(x => ({ account, d: event.d, sym: x.sym.toUpperCase(), qty: +x.qty }));
  })).sort((a, b) => a.d.localeCompare(b.d));
}

// 반환된 series만 가상으로 쓰고, 원본 worth는 참조 복사까지 포함해 건드리지 않는다.
// 가격이 불완전하면 일부 날짜만 가상값으로 채우지 않고 계산을 거절한다.
export function withoutGifts(worth, keys) {
  const gifts = giftEvents(worth, keys);
  if (!gifts.length) return { worth: null, gifts, reason: "선택한 계좌에 증여 기록이 없습니다." };
  if (!worth?.t?.length || !worth?.px) return { worth: null, gifts, reason: "증여 당시 보유종목의 가격 이력이 없습니다." };
  const v = { ...worth.v }, f = { ...worth.f };
  const lastFx = [];
  let knownFx = null;
  for (let i = 0; i < worth.t.length; i++) {
    const candidate=worth.fx?.[i];
    if(Number.isFinite(candidate)&&candidate>0) knownFx=candidate;
    lastFx.push(knownFx);
  }
  for (const gift of gifts) {
    const at = worth.t.indexOf(gift.d);
    const quote = worth.px[gift.sym];
    const isUsd = (worth.cur?.[gift.sym] || (/^\d/.test(gift.sym) ? "KRW" : "USD")) === "USD";
    if (at < 0 || !quote || !Array.isArray(quote[1]) || !worth.v?.[gift.account] || !worth.f?.[gift.account]) {
      return { worth: null, gifts, reason: "증여일이나 종목 가격 이력을 확인할 수 없습니다." };
    }
    if (!Number.isFinite(worth.f[gift.account][at])) return {worth:null,gifts,reason:"증여일의 실제 입출금 기록이 확인되지 않습니다."};
    const [start, prices] = quote;
    const values = [];
    for (let i = at; i < worth.t.length; i++) {
      const price = prices[i - start], fx = isUsd ? lastFx[i] : 1;
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(fx) || fx <= 0 || !Number.isFinite(worth.v[gift.account][i])) {
        return { worth: null, gifts, reason: "일부 날짜의 종가·환율·평가액이 없어 추정할 수 없습니다." };
      }
      const value=gift.qty*price*fx;
      if(!Number.isFinite(value)) return {worth:null,gifts,reason:"비정상 증여 평가액"};
      values.push(value);
    }
    // 같은 계좌에 증여가 여러 번 있어도 원본 배열과 기존 가상 배열을 구분한다.
    if (v[gift.account] === worth.v[gift.account]) v[gift.account] = [...v[gift.account]];
    if (f[gift.account] === worth.f[gift.account]) f[gift.account] = [...f[gift.account]];
    for (let i = at; i < worth.t.length; i++) v[gift.account][i] += values[i - at];
    // 실제 순출금(-증여일 종가)을 되돌린다. 보유 주식은 그대로 남는 가정.
    f[gift.account][at] += values[0];
  }
  return { worth: { ...worth, v, f }, gifts, reason: null };
}
