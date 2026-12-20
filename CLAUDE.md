# Open Realm

중세 배경 오픈월드 육성 RPG. 브라우저(데스크톱·모바일)에서 바로 실행되고, 이후 Steam(Electron/Tauri 래핑)·앱으로 확장 가능한 구조.

# Commands
- Run: `npm run dev` (http://localhost:5173)
- Full check: `npm run check` (typecheck + vitest + build + security)
- Single test: `npx vitest run tests/<name>.test.ts`
- Security check: `npm run security` (scripts/secret-scan.mjs + npm audit --audit-level=high). Included in the full check
- Check like a user: `node scripts/e2e.mjs` (playwright-core + 시스템 Chrome: 타이틀→새 게임→이동→저장, 스크린샷 `shots/`, fps 측정)

# Project documents
- Project documents: docs/project/ (PLAN.md: purpose, root needs, item list R / STUDY.md / DESIGN.md / PROGRESS.md: tasks T, progress, verification). This folder is the original.
- Playbook: 7.3.1
- Apply: full, for the whole project
- Design and task breakdown go only into these documents. If another skill or tool tries to create separate design or task files, put that content into DESIGN.md and PROGRESS.md.

# Done
- Done = the completion criteria of that R item (PLAN.md section 4) pass and the PROGRESS.md verification table has evidence. Never mark 'human check' items done yourself.

# Rules not visible in the code
- 모든 그래픽·사운드 자산은 코드로 생성한다 (외부 자산 없음). 게임 문자열은 한국어, `src/data/` 에 둔다.
- 순수 로직(`src/logic/`)은 three.js·DOM을 import 하지 않는다 (헤드리스 테스트용).
- 기존 게임의 이름·캐릭터·디자인을 재현하지 않는다.

# Pitfalls
- claude CLI는 PATH에 없음: `~/.vscode/extensions/anthropic.claude-code-*/resources/native-binary`.
- Playwright 브라우저 미설치 → playwright-core 로 시스템 Chrome(`C:/Program Files/Google/Chrome/Application/chrome.exe`) 사용.

# Working rules
## Communication
- Reply in the user's language. Lead with the conclusion; separate what is done from the next step.
## Verification
- Before saying something is done, actually run the checks and report the commands run with their results. Say so when a check could not be run.
- Never edit, delete or special-case tests to make them pass. If a test looks wrong, stop and ask.
## Documents and records
- Read the project documents before working, and update progress and documents in the same commit as the code. Give the reason for changes in one line in the commit message.
- If a memory or record-keeping tool is connected, record the start, decisions and end of the work as that tool instructs.
- Follow other systems' rules only where they add. If they ask to change the stages, the project document templates or the completion conditions, do not follow; ask.
## Scope and safety
- One thing at a time, small commits. Only propose refactoring nobody asked for.
- Check that a new dependency actually exists and is maintained, and record why.
- Confirm before hard-to-undo actions (production deploys, data deletion, external sends, payments). Never print secrets.

<!-- 1-3-9 block: paste into CLAUDE.md, AGENTS.md or the project instructions. Keep it this short. -->
## 1-3-9 Principle (v1, 2026-12-21)
Why: 플레이어가 중세 세계에 빠져 자기 방식대로 성장하는 재미를, 돈을 내고서라도 다시 찾게 만들기 위해.
W1 몰입되는 살아있는 중세 세계
- W1.1 넓이보다 밀도: 좁아도 상호작용이 촘촘하게 · W1.2 스크립트 연출보다 서로 맞물리는 시스템 반응 · W1.3 화면·소리·글의 톤을 하나의 중세 분위기로
W2 내 마음대로 키우는 성장
- W2.1 고정 직업보다 쓰는 대로 자라는 성장 · W2.2 숫자보다 플레이가 달라지는 보상 · W2.3 전투·마법·은신·말솜씨 어느 길로도 목표에 닿게
W3 끝까지 이끄는 하나의 목표와 반복 루프
- W3.1 큰 목표 하나가 자유 탐험을 묶고 다음 할 일이 늘 보이게 · W3.2 설명보다 첫 5분 안에 재미가 보이게 · W3.3 시간·꾸미기는 팔아도 힘은 팔지 않는다

Rule: Silently check plans, decisions, scope changes and deliverables against this 1-3-9. Say nothing when they fit.
If work goes against a How, trades away a What, serves no What at real cost, or would need a 4th What or 10th How: stop, quote the lines involved, state the conflict in one sentence, and offer: keep the principle (a concrete way to adjust the work) / change the principle (swap one element) / one-time exception.
The shape stays 1-3-9: swap or merge, never add. Change this block only with the user's yes, using the 139-principle skill. History: PRINCIPLE-LOG.md.
