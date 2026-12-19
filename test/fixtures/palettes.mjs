// 제품 등록부에서 빠진 항목도 검출하도록 승인된 이름과 순서를 독립적으로 확인한다.
export const palettes = ["graphite", "midnight", "stone", "porcelain", "editorial", "obsidian", "silver", "swiss", "grain", "folio"];
// preview-demo.html은 기본 모양에서 data-palette가 없다.
export const demoPalettes = ["default", ...palettes.slice(1)];
