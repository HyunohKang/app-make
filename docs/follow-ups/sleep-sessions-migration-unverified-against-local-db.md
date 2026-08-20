# sleep_participants/sleep_sessions 마이그레이션이 로컬 DB로 검증되지 않음

**증상**: `supabase/migrations/20260820102315_create_sleep_sessions.sql`과
`packages/supabase/src/database.types.ts`의 `sleep_participants`,
`sleep_sessions` 타입을 `supabase db diff`/`supabase gen types`로 생성하지 못하고
손으로 작성했다. `supabase db reset`으로 전체 마이그레이션을 재생해 검증하지도
못했다.

**관찰한 증거**: 이 작업 세션의 컨테이너에서 `bun run db:start`가
`failed to connect to the docker API at unix:///var/run/docker.sock`로
실패했다. `dockerd`를 직접 띄우는 것도 `ulimit: error setting limit (Operation
not permitted)`로 막혔다. 즉 이 환경에는 동작하는 Docker 데몬이 없다.

**추정 원인**: 이 원격 실행 환경(샌드박스 컨테이너)이 Docker-in-Docker를 허용하지
않는 것으로 보인다. 로컬 개발 머신에서는 보통 문제가 없을 것으로 추정한다.

**시도한 것**: `supabase/schemas/30-tables.sql`, `60-policies.sql`에 선언형
스키마를 먼저 작성한 뒤, 기존 `20260809060236_create_profiles.sql` 등 생성된
마이그레이션의 형식(대문자 SQL 키워드, REVOKE 보정 등)을 그대로 따라 마이그레이션
파일과 데이터베이스 타입을 손으로 작성했다. 문법과 제약 조건은 스키마 파일과
맞춰 뒀지만, 실제 Postgres에 재생해 확인하지는 못했다.

**제안하는 다음 단계**: Docker가 동작하는 환경(로컬 개발 머신 등)에서
`bun run db:reset`을 실행해 마이그레이션이 깨지지 않고 재생되는지 확인한다.
이상이 있으면 `supabase db diff -f create_sleep_sessions`로 다시 생성해 이
파일을 교체하고, `bun run db:types`로 `database.types.ts`도 다시 생성한다.
문제가 없으면 이 파일을 지운다.
