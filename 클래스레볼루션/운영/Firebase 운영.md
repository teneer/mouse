# Firebase 수업 운영

교사·학생·만능칠판8은 같은 Firebase HTTPS 함수에 접속한다. 학급 명단 스냅샷, 수업 상태, 응답, 평가·정산과 예약은 Firestore가 보관한다. 새 운영 경로에서 PC 파일 서비스는 파일 바이트의 저장·조회만 담당한다. 학급 홈의 이전 IndexedDB 자료와 기존 Firestore 과제 모듈은 그대로 유지된다. 통합 체크표 편집과 기존 쑥쑥점수 원장은 아직 원본 브라우저를 사용한다. 원본을 열고 명단을 연결한 교사 화면이 모둠점수·황금알의 스냅샷을 운영 서버에 보낸다.

## Firebase 설정

1. 관리자가 사용할 프로젝트와 비용 정책을 확인한다. 운영 코드는 서울 리전 asia-northeast3, 별도의 Firestore Native 데이터베이스 classroom-runtime을 사용한다. 해당 이름의 전용 DB를 먼저 생성한다. 기존 학급 데이터베이스와 규칙을 덮어쓰지 않는다.
2. 클래스레볼루션 디렉터리에서 Node.js 22와 npm ci로 의존성을 설치한다. Firebase CLI로 대상 프로젝트를 지정한다. Firebase 함수와 분 단위 예약 실행에는 해당 서비스에 필요한 IAM 권한과 결제 구성이 필요하다.
3. 관리자만 접근 가능한 임의의 긴 파일 서비스 키를 준비한다. firebase functions:secrets:set CLASSROOM_FILES_KEY --project PROJECT_ID 명령으로 등록한다. CLASSROOM_FILES_ORIGIN에는 Firebase 함수가 접근 가능한 PC 파일 서비스의 HTTPS 주소를 설정한다. 주소가 비어 있거나 PC가 꺼져도 일반 텍스트 활동은 동작한다. 비밀 키와 로컬 운영 설정은 Git에 커밋하지 않는다.
4. 이 패키지의 firebase.json으로 classroom-runtime 전용 규칙과 classroom-lessons 함수 코드베이스만 배포한다. 대상 지정 예시는 firebase deploy --only firestore:classroom-runtime,functions:classroom-lessons --project PROJECT_ID 이다. 수업 API가 학급별 권한을 검사하며, 브라우저에서 해당 DB에 직접 접근하는 규칙은 닫혀 있다.
5. 승인된 관리자의 Application Default Credentials가 준비된 환경에서 node 운영/provision.mjs PROJECT_ID CLASS_ID 를 한 번 실행한다. 영문·숫자·하이픈·밑줄 학급 ID를 사용한다. 기존 학급 ID이면 생성이 실패하여 기존 데이터를 보존한다. 터미널에 나오는 개인 링크로 교사 화면을 연다. 학생 주소는 관리에서 명단을 가져온 뒤 발급하고, 칠판 주소는 수업 화면에서 연다. 학생에게 본인의 링크만 전달한다.

## 파일 저장소

교사용 PC에서 CLASSROOM_FILE_DIR를 선택한 폴더 경로로, CLASSROOM_FILE_KEY를 Firebase 비밀과 같은 값으로 설정한 뒤 node 운영/파일저장소.mjs 를 실행한다. 기본 리스너는 127.0.0.1:8190이다. 승인된 HTTPS 역방향 프록시 또는 터널이 이 리스너로 연결되어야 한다. GitHub Pages 주소나 PC의 localhost 주소만으로는 Firebase에서 PC에 접근할 수 없다.

Google Drive를 선택하려면 PC에서 읽고 쓸 수 있는 Google Drive 데스크톱 동기화 폴더를 CLASSROOM_FILE_DIR로 지정한다. 이 방식은 Drive의 공개 공유 링크를 만들지 않으며 PC 파일 서비스가 켜져 있어야 한다. 파일 저장 성공은 PC 저장 완료 기준이다. Google Drive 원격 동기화 완료 및 PC가 꺼진 상태에서의 Drive API 직접 업로드는 별도 기능이다.

교사 자료는 파일당 20 MiB, 학생 실습 이미지는 2 MiB까지다. 수업 자료는 임의 키를 포함하는 참조 URL로 표시하므로 해당 URL을 수업 밖에 공개하지 않는다. 개인 실습 파일은 교사·제출자 권한을 검사한다. Firebase 함수는 업로드·다운로드 바이트를 중계하고 Firestore에는 소유자, 수업 참조, 형식, 크기와 파일 ID를 남긴다. PC가 연결되지 않으면 업로드 완료로 표시하지 않는다. 원본 파일과 Firestore 데이터를 함께 백업한다.

## 기존 실행본과 이행

과거 PC 교실.json·학생 접속 키는 새 운영 학급과 독립적이다. 운영 자료의 일괄 이행에는 실제 학급 ID·명단 매핑, 기존 첨부 파일 참조 확인이 필요하다. 이전 파일을 자동 변경하지 않는다. 학급의 누적 구조화 기록이 압축 후 6 MiB에 도달하면 추가 변경을 중지하고 보관 오류를 반환한다. 장기 운영 전 학급별 자료량과 호출 비용을 검토한다.

## 검증

운영/firebase.test.mjs는 청크 분할 복원, Firebase 교사·학생 링크, 공식 Firestore 에뮬레이터의 실제 트랜잭션, 중복 요청, 수업 파일 왕복, 개인 실습 파일 접근 권한, PC 파일 서비스 중단 후 텍스트 수업 진행을 검사한다. 에뮬레이터를 가상 프로젝트 demo-classroom으로 실행하고 FIRESTORE_EMULATOR_HOST를 지정한 뒤 node --test 운영/firebase.test.mjs 를 실행한다. 운영 프로젝트의 자료·계정과 분리한다.
