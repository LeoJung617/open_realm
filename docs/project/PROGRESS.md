---
id: 01MAADAZSS6TD84GHHF0G4ZW18
title: Open Realm PROGRESS
---
# Open Realm PROGRESS

## Current status
- 1차(R-01~R-13) 완료·푸시됨(GitHub LeoJung617/open_realm, main = 2209527). 사람 확인 대기 항목은 아래 그대로.
- **2차 진행 중(2026-12-25 시작): 어두운 도트 3D로 전환 + 탐험·발굴 + 독립 플레이 검수 (R-14~R-21).** 계획·설계·공유 계약 코드는 562f99b.
- R-14 도트 렌더링: 저해상도 버퍼(360줄)·정수 배율·깊이 외곽선·색 단계/디더가 게임과 모델 갤러리에서 동작(`shots/lead-px-*.png`, `tests/pixel.test.ts` 7개 통과). 어두운 색 보정·밝기 하한·성능 측정은 남음.
- R-15~R-20: 에이전트 7개(캐릭터·짐승·자연·건물/마을·소품/지하 부품·UI·규칙/데이터)에 파일 단위로 나눠 시작. **12:30경 5시간 사용 한도(429)로 전부 중단** — 모두 읽기 단계였고 파일은 바뀌지 않음. 13:40경 같은 에이전트를 이어서 재개.
- **14:10경 한도로 두 번째 중단, 18:20 재개.** 멈춘 시점의 상태(작업 파일은 모두 디스크에 있음, 커밋은 a6f1e85까지):
  - 리드: 도트 파이프라인·어두운 색 보정·실내 구역·타격감·저장 확장·탐험 기반(시간 걸리는 행동, E키 대상 확장, 살피기 키, 초상화, 새 효과음)·지하 던전 실행부까지 커밋. 다음은 탐험·발굴 실행부(`src/game/explore.ts`).
  - E(규칙·데이터): 저장·탐사 숙련·유물 15개·탐험 지점 32곳·비밀 데이터(`src/data/secrets.ts`) 완료. 남음: `src/logic/secrets.ts`, 삽·보물 지도 아이템, 던전 배치도, 새 적, 정예, 도감, 테스트.
  - C3(소품·지하 부품): `src/models/props.ts`에 소품 다수와 폐허 3종. 남음: `createPoi`, `src/models/cryptkit.ts`.
  - D(UI): 도트 글리프·아이콘·공통 틀·HUD·지도 그리기 초안(새 파일). `src/ui/ui.ts` 교체는 아직.
  - A(인간형): 새 부품 파일 4개(kit·gear·body·outfit). `src/models/humanoid.ts` 교체는 아직.
  - B(짐승): 새 부품과 늑대(새 파일). `src/models/creatures.ts` 교체는 아직.
  - C1(자연): `src/models/nature.ts` 수정 중 — `createNatureGeometries` 내보내기가 빠져 전체 타입 검사가 깨진 상태(재개 때 가장 먼저 복구하도록 지시).
  - C2(건물·마을): `src/models/structures.ts` 대폭 확장(컴파일됨). 마을 재배치(`settlements.ts`)는 아직.
  - 재개 순서: 한도를 아끼려고 E·C3·D·A·C1 다섯을 먼저 잇고, B·C2는 앞의 것이 끝나는 대로 잇는다. 각 에이전트는 `shots/progress/<이름>.md`에 진행 메모를 남긴다(중간에 끊겨도 리드가 읽을 수 있게).
- **19:05경 한도로 세 번째 중단(초기화 22:50), 19:40 사용자 지시로 재개 시도.** 멈춘 시점의 상태(커밋은 6814fde까지, 에이전트 작업 파일은 디스크에 있음):
  - 리드: 탐험·발굴 실행부, 전리품 연출, 지하 부품 연결, 삽 임무 연결, 땅 파는 동작, 적 습성과 상태 이상까지 커밋. 다음: 새 적·정예·실제 던전 연결(E 대기), POI 세트 연결(C3 대기), 새 UI 직접 호출 정리(D 대기), T-37 측정, 통합 검증, 플레이 검수.
  - E: (a) 발굴 규칙 (b) 삽·보물 지도·묘지기 임무까지 완료·커밋(55d7506). 남음: (c) 던전 배치도 (d) 새 적 10종 (e) 정예 (f) 도감. 메모 `shots/progress/E.md`.
  - C3: 지하 부품(`cryptkit.ts`) 완료·연결됨(c6e8f71), 소품 1차분. 남음: `createPoi` 16종, 갤러리. 메모 `C3.md`.
  - D: 새 UI(`ui.ts`·`style.css`·hud·menu 등)가 게임에서 동작. 남음: 타이틀·`main.ts`·`touch.ts` 마무리, 리드가 보낸 결함 3건(유물 카드 아이콘 겹침, 대화 중 벨트 노출, 진행 막대 위치), 화면별 점검. 메모 `D.md`. **미커밋.**
  - A: 새 사람 모형이 게임에서 동작(주인공·주민·도적·보스), 'dig' 동작. 남음: 걸귀·망령·공허 사제·수호자·새 해골. 메모 `A.md`. **미커밋.**
  - C1: 새 식생(`nature.ts`·`vegetation.ts`) 작업 중, 게임에서 보임. 메모 `C1.md`. **미커밋.**
  - B: 18:50 재개 직후 중단. 새 늑대 파일만 있음(게임에는 미연결). 남음: 거미·박쥐·잠복자·사냥개·까마귀, `creatures.ts` 교체.
  - C2: 재개하지 않음. `structures.ts` 확장분만 있음. 남음: 마을 재배치.
  - 에이전트 id: A `a7afd055e27f015ec`, B `a066f3227ffbfc275`, C1 `a64ee314b9b971dc8`, C2 `a2cf200aa9ecf3d61`, C3 `a4f65ea203997c716`, D `a75663b3f5230d255`, E `a5461dd450a85763b` (새로 만들지 말고 메시지로 재개).
- **19:45 사용자 지시(토큰이 너무 빨리 닳음, 5시간 동안 작업이 이어져야 함) → 동시 실행을 2개로 제한.** 여섯을 재개했다가 A·C3·B·C1을 멈추고 E(규칙·데이터)와 D(UI)만 진행. 순서: E·D → A·C3 → B·C1 → C2(여유가 있으면). 한 쌍이 끝나면 다음 쌍을 같은 에이전트 id로 재개. 리드는 스크린샷과 큰 파일 읽기를 줄이고, 에이전트 결과가 올 때 연결·검증만 한다. 리드가 그 사이 해 둔 것: 새 적 야외 배치(`src/game/spawns.ts`, POI 주변 30곳; 데이터에 없는 종류는 건너뜀)와 모형이 아직 없는 종류의 임시 몸(게임이 멈추지 않게).
- **19:55 사용자 지시: 한 번에 1개씩.** D도 멈추고 E(규칙·데이터)만 진행. 순서: E → D → A → C3 → B → C1 → C2(여유가 있으면). 하나가 끝나면 리드가 결과를 연결·검증·커밋한 뒤 다음 것을 같은 id로 재개.
- 19:55 Agent Toolkit(사용자 GitHub `agent_toolkit`, 목록 버전 f5dd12944643) 점검: `recommend`가 고른 꼭 필요한 것 6개 중 5개(Claude Code Setup·Superpowers·Karpathy Skills·Unslop·Playwright MCP)는 이미 설치돼 있음. Blender MCP는 '모든 그래픽을 코드로 생성(외부 자산 없음)' 규칙과 맞지 않아 넣지 않음. 있으면 좋은 것(Pixelcore·Caveman·Ponytail·UI UX Pro Max·Matt Pocock Skills)은 사용자가 고르면 설치(도구 자체 규칙).
- 사람 확인 대기(1차에서 이월): R-08 오디오 톤, R-13 전체 인상, 1-3-9 원칙·PLAN 0~2의 (inferred) 항목, R-11 가격·판매안.
- 시연: `npm run dev` → http://localhost:5173 (또는 `npm run build && npm run preview`).

## Item progress
| R-number | Target date | Status | Progress | Delay | PR |
| --- | --- | --- | --- | --- | --- |
| R-01 | 2026-12-21 | done | 4/4 | | |
| R-02 | 2026-12-21 | done | 3/3 | | |
| R-03 | 2026-12-21 | done | 3/3 | | |
| R-04 | 2026-12-21 | done | 3/3 | | |
| R-05 | 2026-12-21 | done | 3/3 | | |
| R-06 | 2026-12-21 | done | 3/3 | | |
| R-07 | 2026-12-21 | done | 3/3 | | |
| R-08 | 2026-12-21 | human check | 2/2 | | |
| R-09 | 2026-12-21 | done | 3/3 | | |
| R-10 | 2026-12-21 | done | 1/1 | | |
| R-11 | 2026-12-21 | human check | 1/1 | | |
| R-13 | 2026-12-21 | human check | 6/6 | | |
| R-14 | 2026-12-26 | in progress | 1/2 | | |
| R-15 | 2026-12-26 | in progress | 0/3 | | |
| R-16 | 2026-12-26 | in progress | 0/4 | | |
| R-17 | 2026-12-26 | in progress | 0/2 | | |
| R-18 | 2026-12-26 | in progress | 0/2 | | |
| R-19 | 2026-12-26 | in progress | 0/2 | | |
| R-20 | 2026-12-26 | in progress | 0/2 | | |
| R-21 | 2026-12-26 | not started | 0/3 | | |
| R-22 | later | not started | | 사용자 결정 필요 | |

## Tasks
### R-01
- [x] T-01 렌더러·루프·입력·후처리 (12-21)
- [x] T-02 지형 높이 함수 + 지역 레이아웃 + 지형 메시·물·하늘·낮밤 (12-21)
- [x] T-03 식생·구조물 (12-21)
- [x] T-04 플레이어 모델·이동·카메라, fps 측정 (12-21)
### R-02
- [x] T-05 전투 판정·피해 계산 (12-21)
- [x] T-06 적 모델·AI (12-21)
- [x] T-07 사망·부활·타격 피드백 (12-21)
### R-03
- [x] T-08 숙련·레벨·특성 로직 (12-21)
- [x] T-09 마법·활 (12-21)
- [x] T-10 숙련/레벨업 UI (12-21)
### R-04
- [x] T-11 아이템 생성 (12-21)
- [x] T-12 인벤토리·장비 UI (12-21)
- [x] T-13 상인 (12-21)
### R-05
- [x] T-14 마을·NPC (12-21)
- [x] T-15 대화·판정 (12-21)
- [x] T-16 퀘스트·일지·나침반·지도 (12-21)
### R-06
- [x] T-17 조각 3 지역·보스 (12-21)
- [x] T-18 비전투 해법 (12-21)
- [x] T-19 왕성·최종 보스·엔딩 (12-21)
### R-07
- [x] T-20 불 번짐 (12-21)
- [x] T-21 날씨 (12-21)
- [x] T-22 밤 생물·은신 (12-21)
### R-08
- [x] T-23 오디오 엔진·환경음·음악 (12-21)
- [x] T-24 효과음 연결 (12-21)
### R-09
- [x] T-25 타이틀·오프닝 (12-21)
- [x] T-26 저장/불러오기 (12-21)
- [x] T-27 설정 (12-21)
### R-10
- [x] T-28 터치 조작 (12-21)
### R-11
- [x] T-29 수익화·출시 설계서 (12-21) — 초안, 사람 확인 필요
### R-13
- [x] T-30 공유 표면 셰이더(18종 재질: 석재·회반죽·나무·껍질·천·가죽·금속·피부·털·잎·기와·초가·바위·흙·머리카락·뼈) + 매끈한 형태 헬퍼(creased·roundedBox·lathe·sweep·blob) + 갤러리 샘플판 (12-21)
- [x] T-31 캐릭터 고도화: 매끈한 몸·얼굴(눈·눈꺼풀·눈썹·코·입)·머리카락/수염·옷 겹·판금 갑옷·무기 (서브에이전트 A, humanoid.ts) (12-21)
- [x] T-32 몬스터 고도화: 늑대(털 껍질 7겹)·공허 늑대·어미 늑대·사슴·멧돼지·트롤 (서브에이전트 B, creatures.ts) (12-21)
- [x] T-33 자연·건물 고도화: 잎 덩어리 나무·바위·풀숲, 석재/목조/지붕 건물·성·소품 (서브에이전트 C, nature.ts·structures.ts) (12-21)
- [x] T-34 렌더링: 높이 안개·태양 산란, 구름, 지형 셰이더, 풀, 물, 그림자, SSAO, 그레이딩, MSAA (리드) (12-21)
- [x] T-35 품질 단계·성능(1080p 118~198fps)·셰이더 컴파일 시간·통합 검증·독립 리뷰 (리드) (12-21)

### R-14
- [x] T-36 도트 렌더 파이프라인: 저해상도 버퍼·정수 배율(`src/logic/pixel.ts`)·깊이 외곽선(알파 = 외곽선 가중치)·색 단계/디더, 설정 `pixel` 연결, 갤러리 미리보기에 같은 외곽선 (리드) (12-25)
- [ ] T-37 어두운 색 보정·하늘/안개/지형 팔레트(12-25 적용: 잿빛 하늘·지역별 안개색·등불)·밤과 지하 밝기 하한·1080p 성능 측정 (리드) — 측정이 남음. 12-25 19:50: 밝기 설정(`settings.brightness` 0~1, 기본 0.5 = 설계 그대로, 최종 색 보정의 감마로 적용) 추가 — 자정 들판 비교 `shots/br-0.png`(기본)·`shots/br-1.png`(최대). 설정 화면 슬라이더는 D에게 요청. 1080p 성능 측정은 에이전트가 모두 멈춘 뒤 단독으로

### R-15
- [ ] T-38 인간형 재설계: 주인공·주민·인간형 적 + 구울·망령·공허 사제·납골당 수호자 (에이전트 A, `src/models/humanoid.ts`)
- [ ] T-39 짐승 재설계 + 거미·박쥐·늪 잠복자·뼈 사냥개·까마귀 (에이전트 B, `src/models/creatures.ts`)
- [ ] T-40 새 적을 게임에 연결(`src/entities/enemy.ts`, 스폰, 갤러리·게임 스크린샷) (리드) — 12-25 19:40: 새 적이 오기 전에 행동 방식부터 준비(`src/game/ai.ts` HABITS: 걸귀 도약, 망령 순간이동+한기 화살, 공허 사제 주문, 수호자·용사 버팀, 거미줄, 박쥐 치고 빠지기, 늪 잠복자 매복, 뼈 사냥개)와 플레이어 상태 이상(화상·한기·거미줄·감전·흡혈, 구르면 불과 거미줄이 풀림, HUD 아이콘). 기존 모형에 습성을 씌워 수치 확인: 박쥐 접근→타격→8 m 이탈 반복, 거미줄 속도 0.45→구르기 후 1, 화상 초당 2.5%, 망령 맞으면 7 m 밖으로 이동·5초 대기, 잠복자 5 m 안에서 솟구쳐 강타. 남음: E의 적 정의와 A·B의 모형 연결 12-25 19:55: E의 새 적 12종(10종 + 등불지기·왕릉지기) 정의가 들어옴. 물리 저항(`resist.physical`) 연결. 몸은 A·B가 올 때까지 임시(해골/늑대) 12-25 20:00: 정예 연결 — `spawnEnemy`가 `rollElite`로 굴림(우두머리·무해한 짐승·소환·분열체·첫 늑대 제외), `Enemy.makeElite`(체력·피해·속도·저항·경험치·전리품·분열, 바닥의 색 고리, 몸 1.12배), 이름줄 위 수식어, 처음 볼 때 안내 한 줄. 확인: 평지 늑대 300마리 중 5.7%가 정예, 불타는+분열하는 늑대 체력 44→69·경험치 2.88배, 죽이면 작은 것 둘(체력 15, 전리품 없음), 장비 1개 추가 드롭; 화면 `shots/elr-0.png`. E 자체 보고: 정예 8종·도감 24종·데이터 테스트. 리드 재실행: tsc 통과, vitest 30개 파일 / 315개 통과, 실제 트리 빌드 통과

### R-16
- [ ] T-41 나무·덤불·풀 재설계와 지역별 배치·오염 지대 (에이전트 C1, `nature.ts`·`vegetation.ts`·`grass.ts`)
- [ ] T-42 건물 재단장과 애쉬포드 재구성(목책·묘지·예배당·망루) (에이전트 C2, `structures.ts`·`settlements.ts`)
- [ ] T-43 야외 소품·POI 세트·지하 부품 (에이전트 C3, 새 파일 `props.ts`·`cryptkit.ts`) — 12-25 18:50: 지하 부품과 소품 1차분을 중간 저장으로 커밋(C3 계속 작업 중, POI 세트 `createPoi` 남음)
- [ ] T-44 POI 배치·발견·지도 표시 (리드) — 12-25: `src/game/explore.ts`가 32곳을 세우고(충돌·불·지하 입구 포함) 30 m 안에 들어가면 발견 처리, 걸으면 지도 안개가 걷힘. 임시 모형으로 동작 확인(`shots/ex-0.png`). 남음: 실제 POI 세트 교체, 식생 비우기, 지도 표시(UI)

### R-17
- [ ] T-45 도트 UI 전면 재작업: 글꼴·아이콘·HUD·소지품·숙련·지도·일지/도감·대화·상점·타이틀 (에이전트 D, `src/ui/**`·`src/main.ts`)
- [ ] T-46 게임 쪽 연결: 미니맵·조각 진행·유물 알림·보물 지도·전리품 이름표 (리드)

### R-18
- [ ] T-47 탐사 숙련·유물·POI·발굴지·보물 지도·비석·제단 규칙과 데이터, 테스트 (에이전트 E, `src/logic`·`src/data`·`tests`) — 12-25 19:00 중간 저장: 발굴 규칙(`logic/secrets.ts`, API 고정)·삽과 보물 지도 아이템·묘지기의 삽 임무(하겐 대화, `tests/gravedigger.test.ts`)·`tests/secrets.test.ts` 41개. 남음: 던전 배치도, 새 적 10종, 정예, 도감
- [ ] T-48 발굴·감지·비석·제단을 게임에 연결, 저장 확장 (리드) — 12-25: 새 상태 8개 필드의 저장·불러오기 연결(`src/game/persistence.ts`) 완료. 살피기(V: 땅을 따라 퍼지는 고리·빛기둥 표시·쿨다운), 삽으로 파기(시간 걸리는 행동·전리품·유물·습격), 비석 읽기(숨은 자리 드러남), 제단 축복(대가 있는 선택 1회), 보물 지도 읽기, 유물·축복 효과의 능력치 반영을 규칙 함수(`src/logic/secrets.ts`)로 연결하고 통합 빌드에서 확인(`shots/ex2-*.png`, `shots/ex3-0.png`, `shots/ex4-2.png`, 오류 없음). 남음: 실제 소품 모형, 도트 UI의 표시(행동 막대·표식·유물 카드·보물 지도), 삽 입수 퀘스트 확인 12-25 19:00: 삽 임무 연결 — 하겐에게 새 소식 표시, 임무 표식이 역병 언덕(POI)을 가리킴(`QUEST_POI_TARGETS`), 땅 파는 동작(삽이 손에 나타남), 제단 축복 아이콘, 이미 캔 보물의 지도는 다시 떨어지지 않음. 확인: 하겐 대화로 삽·임무 받기(`shots/gq-0.png`), 표식 좌표 (-110, 195), 파는 모습(`shots/dig-0.png`)

### R-19
- [ ] T-49 던전 배치도·파서·연결성 테스트 (에이전트 E) — 12-25 19:55 중간 저장: 배치도 8개(큰 것 3 + 봉분 5), `src/logic/dungeon.ts`, `tests/dungeons.test.ts` 21개
- [ ] T-50 지하 구역(입장·퇴장·배치도에서 짓기·횃불·보상) (리드) — 실내 구역 규칙(`logic/world.ts` registerZone, `tests/zones.test.ts` 5개) 완료. 12-25: 실행부 `src/game/dungeon.ts`(배치도에서 짓기·페이드 입퇴장·무리·횃불·상자·끝방 보상)가 임시 부품으로 동작(`shots/dg-0.png`, `shots/dg-1.png`, 56fps, 오류 없음). 남음: 실제 지하 부품 교체, 지상 입구 연결, 실제 배치도로 확인 12-25 18:50: C3의 지하 부품(`src/models/cryptkit.ts`)을 실행부에 연결(`new Dungeons(this, createCryptKit)`). 네 테마(묘지·가라앉은 사당·서리 무덤·봉분) 시험 배치도로 입장해 화면 확인, 오류 없음, 60fps(`shots/ck-0.png`~`ck-2.png`, `shots/ck-sunken-0.png`, `ck-frost-0.png`, `ck-barrow-0.png`). 남음: E의 실제 배치도(`data/dungeons.ts`가 아직 비어 있음)로 입구부터 보상까지 확인 12-25 19:55: 실제 배치도로 확인 — 애쉬포드 납골당 POI 문에서 E키로 내려가 무리 7(해골·해골 궁수·걸귀 3·납골당 수호자), 전멸 뒤 궤를 열어 유물 `last_chalice`·`dungeonsCleared` 기록, 오류 없음(`shots/rd-1.png`). 지하에서는 나침반의 임무 표식을 끔. 남음: 나머지 7곳 순회, 새 몸(지금은 임시 몸) 12-25 19:55: 나머지 7곳도 입장→전멸→궤→복귀를 숫자로 확인(유물 `vigil_candle`·`empty_urn`·`hound_skull`), 오류 없음

### R-20
- [ ] T-51 정예 수식어 규칙과 데이터, 테스트 (에이전트 E)
- [ ] T-52 타격감(히트스톱·섬광·흔들림)·전리품 빛기둥과 이름표·정예 적용 (리드) — 12-25: 맞은 적 흰 번쩍임·실시간 히트스톱·치명타 연출·재로 흩어지는 죽음(`src/fx/bodyfx.ts`, `shots/feel-strip.png`) 완료. 12-25 18:45: 전리품 연출(`src/game/pickups.ts`, `src/models/loot.ts`): 물건마다 포물선으로 튀어나와 떨어지고, 종류별 작은 모형(검·도끼·활·방패·투구·갑옷·물약·책 등 20종), 등급별 빛기둥(마법 파랑·희귀 노랑·전설 주황, 높이 차등), 희귀 이상은 소리와 불빛, 금화는 다가가면 끌려옴, 상자·보스·던전 보물도 같은 방식으로 쏟아짐, 땅에 남은 전리품은 저장 시 가방에 넣은 것으로 기록(끄고 켜도 잃지 않음). 확인: `shots/loot-0.png`·`loot-1.png`(등급 세 가지), 저장 비교(가방 5개/금 30 → 저장본 6개/금 80). 이름표는 `pickups.labels()`로 준비됨(새 UI의 `lootLabel` 연결 뒤 화면 확인 필요). 정예는 남음

### R-21
- [x] T-53 플레이 도구 `scripts/play/`(키·마우스 입력 + N초 진행, 명령 사이 게임 정지, 스크린샷만 돌려줌): 타이틀→새 게임→이동→공격→시점 회전 확인 (리드) (12-25)
- [ ] T-54 게임을 모르는 새 에이전트의 플레이 검수 → `docs/reviews/` 보고서
- [ ] T-55 '심각' 문제 수정 후 재검수

## Next / blocked
- **이어서 할 때 여기부터:** ① 에이전트 7개가 끝났는지 확인(끝나지 않았으면 같은 에이전트에 메시지로 재개, 새로 만들지 않음) ② 리드 작업 T-37 → T-48·T-50·T-52(규칙/데이터가 오면 연결) → T-40·T-44·T-46 통합 ③ `npm run check`·e2e·flow·systems·touch·perf ④ T-53~T-55 독립 플레이 검수 ⑤ 문서·커밋.
- 사용 한도: 에이전트를 한꺼번에 돌리면 5시간 한도에 다시 걸릴 수 있음. 걸리면 이 문서의 Current status·Tasks 체크 상태와 `shots/progress/*.md`가 멈춘 지점이다. 에이전트 ID: A `a7afd055e27f015ec`, B `a066f3227ffbfc275`, C1 `a64ee314b9b971dc8`, C2 `a2cf200aa9ecf3d61`, C3 `a4f65ea203997c716`, D `a75663b3f5230d255`, E `a5461dd450a85763b`.
- 사용자 확인 대기: 1-3-9 원칙, PLAN 0~2의 (inferred) 항목, R-08 소리 톤, R-11 가격·판매안, R-13 전체 인상. 2차 결과물(R-14~R-21)의 전체 인상도 사람 확인이 필요.
- 승인 없이는 하지 않음: git push, 공개 배포(R-12), Steam 등록(R-22).

## Decisions
| Date | Decision | Options not taken | Reason |
| --- | --- | --- | --- |
| 2026-12-21 | 브라우저 3D(three.js + TypeScript + Vite) | Godot(설치돼 있음), 2D 픽셀(Pixelcore) | 시연이 가장 쉽고(URL/로컬), 헤드리스 테스트·브라우저 자동화로 AI가 검증 가능, 이후 Electron/Tauri로 Steam 래핑 가능. 3D가 '스카이림/디아블로' 몰입 기대에 더 가까움 |
| 2026-12-21 | 모든 자산을 코드로 생성 (로우폴리 + 절차 오디오) | 외부 무료 자산 | 라이선스 위험 없음, 고유한 톤(W1.3) |
| 2026-12-21 | 플레이북 Full 적용, 문서는 압축형 | Custom | 사용자가 계획·프로세스 수립을 명시적으로 요청 |
| 2026-12-21 | 한국어 UI 우선, 문자열은 데이터로 분리 | 영어 우선 | 시연 대상이 한국어 사용자 |
| 2026-12-21 | 병렬 작업: 모델·순수 로직/콘텐츠·오디오를 서브에이전트 3개에 폴더 단위로 분리, 리드가 엔진·세계·게임 결합·UI | 혼자 순차 작업 | 무인 시간 안에 범위를 끝내기 위해; 폴더 경계로 충돌 방지 |
| 2026-12-21 | 브라우저 검증은 `vite preview`(빌드본)로 | dev 서버 | dev 서버는 다른 작업자의 파일 수정마다 HMR 새로고침이 일어나 테스트가 중간에 끊김 |
| 2026-12-21 | 비주얼 고도화는 '스타일라이즈드 하이파이': 이미지 텍스처 대신 정점 속성(surf)+휴지 자세 좌표로 그리는 절차적 표면 셰이더 | 외부 텍스처/PBR 자산, 캔버스 텍스처+UV | '모든 자산은 코드로' 규칙 유지, UV 없이 모든 기존 모델에 즉시 적용, 스키닝 메시에서도 무늬가 미끄러지지 않음 |
| 2026-12-21 | R-13 병렬화: 캐릭터·몬스터·자연/건물을 서브에이전트 3개에 파일 단위로 분리(공유 셰이더·헬퍼·렌더링은 리드) | 혼자 순차 | 범위가 커서; 공개 API 불변 조건으로 게임 코드 충돌 방지 |
| 2026-12-21 | 점광원은 고정 개수 풀(`LightPool`, 6개)로: 모닥불·조각·마법탄이 매 프레임 요청, 카메라에 가까운 순으로 배정 | 광원 추가/숨김 | three.js는 광원 개수를 셰이더에 컴파일 → 개수가 바뀔 때마다 모든 재질 재컴파일(표면 셰이더 1개당 ~1 s, 마을에서 20 s 멈춤 관찰) |
| 2026-12-21 | 표면 노이즈를 해시 8회 → 256² 격자 텍스처(코드 생성) 4회 texelFetch로 | 해시 노이즈 유지 | Windows(ANGLE/D3D) 셰이더 컴파일이 프로그램당 2.9 s → 1.0 s; 모든 분기에 인라인되므로 코드 크기가 곧 컴파일 시간 |
| 2026-12-21 | SSAO는 깊이만으로(법선은 이웃 깊이에서 복원) 반해상도 + 깊이 인식 블러, 고품질에서만 | 법선 패스 추가, 라이브러리 SAOPass | 두 번째 지오메트리 패스 없이 접촉 그림자; 장면 패스가 자체 MSAA 타깃을 가져 후처리 타깃은 MSAA 불필요 |
| 2026-12-25 | 화풍을 '어두운 도트 3D'로: 지금의 3D 장면을 360줄로 그려 정수 배율로 키우고, 깊이 외곽선·색 단계·어두운 색 보정을 더함 | 2D 도트로 전면 재제작, HD-2D(스프라이트 캐릭터) | 사용자 지시 "지금 만든 기준에서 발전"; 저해상도가 도형 티를 가리고 실루엣을 살림; 시스템·세계를 그대로 씀 |
| 2026-12-25 | 질문 없이 리드가 전부 결정·실행하고, 검수는 게임을 모르는 새 에이전트가 실제로 플레이해서 함 | 화풍 시안을 보여주고 승인받기 | 사용자 지시(2026-12-25) |
| 2026-12-25 | 여덟 번째 숙련 '탐사'는 `SKILL_IDS` 밖의 별도 트랙(`src/logic/survey.ts`) | `SKILL_IDS`에 추가 | 기존 테스트가 숙련 7개를 고정하고, 테스트는 통과시키려고 고치지 않는 규칙 |
| 2026-12-25 | 외곽선은 장면 합성 패스에서 깊이만으로: 1/거리의 이웃 2차 차이(평면은 기울기와 상관없이 0), 가까운 쪽 색을 어둡게 한 1픽셀. 장면 타깃의 알파를 외곽선 가중치로 씀(풀은 0) | 법선 버퍼 추가, 뒤집은 껍질 메시 | 지오메트리 패스를 늘리지 않고, 풀·잎처럼 테두리가 낙서가 되는 것만 골라 뺄 수 있음 |
| 2026-12-25 | 병렬 7개 에이전트를 파일 단위로 분리(캐릭터·짐승·자연·건물/마을·소품/지하·UI·규칙/데이터), 리드는 렌더링·게임 연결·통합·검증 | 순차 작업 | 범위가 커서; 공개 API·선택자 불변 조건으로 충돌 방지 |

## Lessons
- 2026-12-25 2차: 에이전트 7개를 한꺼번에 띄우자 약 15분 만에 5시간 사용 한도(HTTP 429)에 걸려 전부 멈췄다(읽기 단계라 파일 손실은 없었음). → 큰 병렬 작업 전에 멈춘 지점을 문서에 먼저 적고 커밋해 둘 것. 재개는 같은 에이전트에 메시지로(새로 만들면 읽은 내용을 다시 읽음).
- 2026-12-25 R-14: 깊이 외곽선은 풀 포기마다 테두리를 그려 초원이 낙서처럼 된다 → 장면 색 타깃의 알파를 '외곽선 가중치'로 써서 풀은 0을 쓰게 한다. 먼 능선의 끊긴 점선은 외곽선을 28~85 m에서 사라지게 해 줄였다.
- 2026-12-21 R-13: 큰 절차적 셰이더는 Windows Chrome(ANGLE→D3D 컴파일러)에서 프로그램당 수 초가 걸린다. ① 광원 개수·렌더 타깃(캔버스 vs HDR 타깃)이 바뀌면 같은 재질도 새 프로그램이 된다 → 광원은 고정 풀, 예열(compile)은 실제 타깃을 묶고 ② 노이즈 함수 호출은 모든 분기에 인라인되므로 텍스처 조회로 코드를 줄이고 ③ `renderer.info.programs`의 cacheKey로 변종 수를 세어 확인한다.
- 2026-12-21 R-13: `git worktree remove --force`는 작업 트리 안의 접합점(junction)을 따라가 원본 node_modules 일부를 지웠다 → 임시 작업 트리에 node_modules를 링크하지 말 것(복구: 서버 종료 후 `npm ci`).
- 2026-12-21 R-13: 여러 에이전트가 동시에 GPU 브라우저를 돌리면 측정 스크립트의 페이지가 'Target crashed'로 죽을 수 있다 → 성능 측정은 다른 브라우저 작업이 없을 때만.
- 2026-12-21 setup: claude CLI가 PATH에 없음(VSCode 확장) → `~/.vscode/extensions/anthropic.claude-code-*/resources/native-binary` 를 PATH에 추가하면 agent_toolkit 설치기가 동작.
- 2026-12-21 build: 환경광(PMREM)을 고정 세기로 두면 밤이 낮처럼 밝아진다 → 낮 비율로 세기 조절.
- 2026-12-21 build: `npm run check`의 vitest가 5번 중 2번 "Cannot read properties of undefined (reading 'config')"로 전 스위트 로드 실패. 둘 다 소스 수정 직후(dev 서버 HMR·의존성 최적화가 같은 순간에 돎)였고, 수정 없이 재실행하면 매번 통과(`npx vitest run` 3회, `npm run check` 2회 연속 통과). 원인 미확정 — 관찰 계속. 실패한 check는 build를 건너뛰므로 브라우저 검증 전 빌드본이 최신인지 확인할 것.
- 2026-12-21 build: 터치 테스트가 실제 버그 발견 — 오프닝 이야기 화면이 클릭·탭을 받지 않음(#ui pointer-events:none). 키보드로만 넘어가서 데스크톱 테스트로는 안 보였음.
- 2026-12-21 build: 테스트 실패 2건은 게임이 아니라 테스트 쪽 원인(웅크림 상태가 다음 단계로 이어짐, 스폰은 35 m 밖에서만) — 스크린샷과 단독 재현으로 먼저 원인 확인.

## Verification
| R-number | Result (matches / differs) | Evidence link (test, PR) | Review (independent / self-review / human) | Date |
| --- | --- | --- | --- | --- |
| R-01 | matches (fps는 1600×900 기준 56~60, 1080p 미측정) | `node scripts/e2e.mjs` "player moves with W 10.8 m", "fps 57"; `tests/world.test.ts` 9개(지형 높이 = 렌더 높이, 왕성 길 통행 가능); 스크린샷 `shots/scene-*.png`(마을·늪·숲·서리봉·밤) | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-02 | matches | `scripts/systems.mjs` "enemies detect and chase 32.9→22.6 m", "enemies attack the player", "respawn at campfire with full health"; `tests/combat.test.ts`, `tests/enemies.test.ts` | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-03 | matches | `tests/progression*`·`tests/perks.test.ts`(특성이 동작 변경), `tests/spells*` — vitest 145 passed | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-04 | matches | `tests/items.test.ts`, `tests/inventory.test.ts`; `scripts/systems.mjs` "buy an item at the smith 500→426", "sell an item 426→451" | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-05 | matches | `tests/dialogue.test.ts`(설득 판정), `tests/quests*`(상태 전이); `scripts/flow.mjs` "dialogue opens", "Elda gives the shard quest"; "main quest tracked for the compass" | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-06 | matches | `scripts/flow.mjs` 16/16: 은신으로 조각1, 모르가·말렉 대화 후 조각, 결계 해제, 성문 통과, 왕 대화, 엔딩 화면. 비전투 해법: 조각1 은신(E2E), 조각2 설득/뇌물/위협·조각3 편지(대화 데이터·`tests/dialogue.test.ts`) | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-07 | matches | `scripts/systems.mjs` "fire ignites and spreads 389 cells", "rain puts the fire out 389→0", "undead rise at night 2 skeletons"; `tests/fire.test.ts`, `tests/stealth*` | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-08 | 사람 확인 필요 | 오디오 에이전트: 55개 효과음·8개 분위기 브라우저 재생 오류 없음, 피크 레벨 측정. `audio-test.html`에서 청취 필요 | human (대기) | 2026-12-21 |
| R-10 | matches | `scripts/touch.mjs` 4/4(915×412 터치 에뮬레이션): 터치 버튼 표시, 스틱 이동 8 m, 공격 버튼 휘두르기 | self-review | 2026-12-21 |
| R-13 | matches (1)~(7); (8) 사람 확인 | (1) 갤러리 `surfaces`·`surfaces2` 샘플판(18종) (2) `shots/gallery-heads.png`·`gallery-chars.png`·`gallery-knight.png` (3) `shots/gallery-bst-*.png`·`gallery-creatures.png` (4) `shots/gallery-trees*.png`·`gallery-house.png`·`gallery-castle.png`·`scene-forest.png` (5) 게임 스크린샷(마을·숲·늪·서리봉·밤, look.mjs) (6) `BASE=http://localhost:4173/ node scripts/perf.mjs high` 1080p: 마을 126 / 숲 124 / 늪 197 / 서리봉 153 / 왕성 169 / 마을 밤 120 fps, 최대 프레임 58 ms (7) `npm run check`(vitest 145 passed, build, secret-scan 0, audit 0) · e2e 9/9 · flow 16/16 · systems 11/11 · touch 4/4, 콘솔 오류 0. 부가: 타이틀까지 22.9 s → 4.4 s(변경 전 2.3 s), 지역 첫 진입 멈춤 20 s → ≤0.25 s | self-review + independent (렌더링·광원 리뷰: 버그 없음, 시각 문제 3건 중 2건 수정 — AO 안개 후광·역광 1프레임 지연. 메뉴 중 마법탄 빛 꺼짐은 영향 작아 보류) | 2026-12-21 |
| R-09 | matches | `scripts/e2e.mjs` 9/9(오프닝 중 저장 후 이어하기 포함): 타이틀→새 게임→이동→저장→새로고침→이어하기 위치·금화 유지; `scripts/systems.mjs` "settings change graphics quality"; `tests/save*`(손상 데이터 거부) | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |

## Security check
| # | Criterion (pass/fail) | Result | Evidence link | Date |
| --- | --- | --- | --- | --- |
| S1 | No secrets or personal data in the repository, deliverables or logs | pass | `npm run security` → "secret-scan: 119 files clean" (R-13 이후 재실행) | 2026-12-21 |
| S2 | New dependencies exist, are maintained, no known vulnerabilities | pass | `npm audit --audit-level=high --omit=dev` → "found 0 vulnerabilities"; 런타임 의존성 three·@fontsource 2종뿐 | 2026-12-21 |
| S3 | External input validated (저장 데이터 불러오기 검증) | pass | `src/logic/save.ts` parseSave 깊은 검증·예외 없음 + 테스트; 대화·이름 텍스트는 esc() 처리 | 2026-12-21 |
| S4 | Agent permission combinations | pass | `.claude/settings.json` deny(비밀 파일 읽기)·ask(push·배포); 외부 전송 없음 | 2026-12-21 |
| S5 | Way back (git 롤백) | pass | 로컬 git 커밋 단위 | 2026-12-21 |
| S6 | Laws and terms recheck | 사람 확인 | 게임 등급 분류·스토어 약관은 출시 전 사람 확인 (STUDY 법규 표) | 2026-12-21 |

## Done
- R-01, R-02, R-03, R-04, R-05, R-06, R-07, R-09, R-10 (2026-12-21)
- 독립 리뷰(2026-12-21): 대화 종료 키가 주문 시전·메뉴 열기로 새는 문제, 말렉 동료가 불러오기 후 사라짐, 공허왕 약화가 불러오기 때만 적용, 오프닝 중 저장 시 습격 사라짐, 보스 전리품 유실, 동료 말렉이 화상으로 죽음, 대화 중 화염 사망, 편지 의뢰 미완료 — 모두 수정, 브라우저 검증 재통과.
