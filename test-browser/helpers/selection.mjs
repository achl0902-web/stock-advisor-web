import assert from "node:assert/strict";

// 실제 선택/비선택 버튼을 같은 화면에서 비교한다. 포커스 링은 선택 단서로 세지 않는다.
// 계산 스타일 차이는 최소 신호다. 대비와 실제 식별성은 별도로 확인한다.
export async function assertSelection(group, selector) {
  const selected = group.locator(selector + '[aria-pressed="true"]').first();
  const plain = group.locator(selector + ':not([aria-pressed="true"])').first();
  for (const item of [selected, plain]) {
    assert.ok(await item.isVisible(), "선택과 비교할 항목이 보여야 한다");
  }
  const cues = item => item.evaluate(el => {
    const s = getComputedStyle(el);
    if (s.opacity === "0") throw new Error("투명한 선택 항목");
    const marker = pseudo => {
      const p = getComputedStyle(el, pseudo);
      return p.display === "none" || p.visibility === "hidden" || p.opacity === "0" || p.content === "none"
        ? null : [p.content, p.width, p.height, p.transform];
    };
    return {
      line: s.textDecorationLine,
      icons: [...el.querySelectorAll("svg, img, [aria-hidden=true]")].filter(node => {
        const style = getComputedStyle(node);
        return node.getClientRects().length && style.visibility === "visible" && style.opacity !== "0";
      }).length,
      shadow: s.boxShadow.replace(/rgba?\([^)]+\)/g, ""),
      edges: [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth],
      before: marker("::before"), after: marker("::after"),
    };
  });
  assert.notDeepEqual(await cues(selected), await cues(plain), "색 외에도 선택을 나타내는 단서가 필요하다");
}
