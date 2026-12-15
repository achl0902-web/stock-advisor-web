# 이어지는 화면 · 확인 도구

운영 화면 코드는 `assets/`와 `src/`에 있고, 이 폴더는 가상 데이터로 현행과 후보를 견주는 도구다. 운영 화면은 이 폴더를 읽지 않으므로 병합할 때 빼도 된다.

```sh
git worktree add ../base origin/main && npm ci && ln -s "$PWD/node_modules" ../base/node_modules
node lab/continuity/compare.mjs ../base          # 같은 일의 누름·시간·복귀 자리
node lab/continuity/film.mjs ../base a.json      # 프레임 기록(후보는 첫 인자를 . 으로)
node lab/continuity/build-preview.mjs ../base out # 휴대폰 미리보기(index.html=후보, now/=현행)
node --test test-browser/continuity.test.mjs     # 이어짐 회귀 검사
```

시스템 Chromium은 `PLAYWRIGHT_CHROMIUM_PATH`로 지정한다. `demo-data.js`의 회사·가격·계좌·판단은 모두 지어낸 값이다.
