# 가상 캘린더 입력 비교 (#85)

프론트엔드에서 입력 부담을 비교하는 독립 실험입니다. 앱 라우트에 연결하지 않습니다. 기존 WeeklyPattern, DateTab, ModeToggle, TimeSlot과 슬롯 그룹화 함수를 그대로 사용합니다. 테스트 HTML은 외부 통신을 차단하며, Google 인증이나 실제 일정 조회, 응답 전송, 계정 저장을 하지 않습니다.

## 실행 방법

앱 의존성이 설치된 환경에서 Node 22.22 이상으로 실행합니다. 실험 전용 도구와 출력 파일은 작업용 임시 폴더에 둡니다. 아래 예시는 저장소 루트 기준입니다.

```sh
LAB="$PWD/apps/web/tests/calendar-lab"
OUT="$(mktemp -d)"
npm install --prefix "$OUT" --no-save esbuild@0.28.2 playwright@1.61.1
export NODE_PATH="$OUT/node_modules"
"$OUT/node_modules/.bin/playwright" install chromium
node --experimental-strip-types --test "$LAB/busy.test.mjs"
node "$LAB/build.mjs" "$OUT/lab.html"
cd "$OUT"
node --experimental-strip-types "$LAB/compare.mjs" lab.html 10
node --experimental-strip-types "$LAB/compare.mjs" lab.html 10 mobile
```

lab.html을 브라우저로 열면 직접 비교할 수 있습니다. 같은 시나리오에서 두 방식을 번갈아 진행하면 각 방식의 최근 성공 기록이 함께 나옵니다. 새로고침하거나 일정을 바꾸면 이전 기록은 지워집니다.

## 비교 기준

- 2027년 1월 4일부터 7일 또는 14일, 매일 한국 시간 18~23시의 1시간 단위 후보입니다. 가상 일정은 시작과 종료 시각만 사용합니다. 조금이라도 겹치면 해당 칸은 불가로 제안합니다. 끝과 시작만 맞닿으면 겹침에서 제외합니다.
- 정답은 원본 시나리오의 날짜와 시각으로 별도 계산합니다. 일정이 있는 칸은 불가, 나머지는 가능입니다. 전체 35칸 또는 70칸이 일치할 때만 성공으로 기록합니다.
- 직접 입력은 한 주 또는 매주 같은 패턴이면 ‘안 되는 시간만 표시’로 주간 격자에서 입력합니다. 주마다 다르면 ‘언제든 가능’을 전체에 적용한 뒤 날짜별로 다른 시간을 불가로 바꿉니다. 모든 경우에 가능한 최단 경로를 탐색한 결과는 아닙니다.
- 가상 캘린더는 ‘언제든 가능’과 ‘기간 전체에 적용’ 후 바쁜 시간을 미리 보고 적용합니다. 겹치는 일정이 없어도 비교를 위해 미리보기를 열고 닫습니다.
- 주간 패턴을 여는 첫 클릭부터 테스트 제출까지 버튼, 탭, 펼치기, 선택 칸 등 클릭 이벤트를 셉니다. 페이지 로드, 실험 조건 선택, 스크롤 동작 횟수는 제외합니다. 소요 시간은 performance.now로 기록합니다. 자동화 도구의 대기와 스크롤 시간은 포함됩니다.
- Chromium 1280×960 마우스와 375×812 터치 에뮬레이션을 사용합니다. 각 조건에서 한 번씩 예열한 뒤 실행 순서를 교차해 방식별 10회씩 측정합니다. runs.json과 touch.json에 회차별 결과를 남깁니다.
- 자동 조작 시간은 실제 사용자가 일정을 해석하고 대조하는 시간이나 로그인, 권한 동의, 네트워크 대기 시간을 반영하지 않습니다. 입력 횟수를 우선 비교합니다.
