-- 농장 투약관리 시스템 — Supabase 초기 스키마
-- Supabase 프로젝트의 SQL Editor에서 전체를 한 번에 실행하세요.
-- 재실행해도 안전하도록 대부분 idempotent 하게 작성했습니다(테이블/정책이 이미 있으면 건너뜀).

create extension if not exists pgcrypto;

-- ─────────────────────────────────────────────────────────────────────────
-- updated_at 자동 갱신 트리거
-- ─────────────────────────────────────────────────────────────────────────
create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ─────────────────────────────────────────────────────────────────────────
-- 마스터 데이터: 농장 / 약품 / 백신 / 사료첨가제
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists farms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner text not null,
  type text not null default '육계',
  count int,
  address text not null,
  phone text,
  vet text,
  vet_phone text,
  houses int,
  focus text,
  notes text,
  owner_birth date,
  barn_range text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 기존 배포본에 이미 farms 테이블이 있을 경우를 위한 컬럼 추가 (처방전 발급에 필요)
alter table farms add column if not exists owner_birth date;
alter table farms add column if not exists barn_range text;

create table if not exists drugs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null default '항생제',
  ingredient text,
  maker text,
  dose text,
  withdrawal text,
  indication text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists vaccines (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  disease text,
  method text not null default '음수백신',
  age text,
  dilution text,
  maker text,
  ingredient text,
  species text not null default '공통',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 기존 배포본에 이미 vaccines 테이블이 있을 경우를 위한 컬럼 추가
alter table vaccines add column if not exists maker text;
alter table vaccines add column if not exists ingredient text;

-- 축종 구분(육계/산란계/공통) — 투약 프로그램에서 농장 축종에 맞는 백신만 고르게 한다.
-- 기본값을 '공통'으로 둔 것은 의도적이다. 이미 등록된 백신은 축종 정보가 없으므로
-- 잘못 감추는 것보다 전 축종에 그대로 보이는 편이 안전하다.
alter table vaccines add column if not exists species text not null default '공통';

create table if not exists feeds (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null default '영양제·비타민',
  ingredient text,
  maker text,
  dose text,
  period text,
  effect text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────────────────
-- 투약 프로그램 (일자별 계획은 JSONB — 단일 블록으로 편집/저장되고
-- 기존 로컬 백업 JSON 구조를 그대로 담을 수 있어 마이그레이션이 쉬움)
--
-- days 원소 형태: { day:int, drugs:[{drugId:uuid|null, name:text}], vaccine:{vaccineId:uuid|null, name:text}|null, note:text }
-- feed_items 원소 형태: { feedId:uuid|'__custom__'|null, name:text, dose:text, period:text }
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists programs (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text,
  name text not null,
  duration int not null default 30,
  placement_date date,
  species text,
  breed text,
  houses int,
  bird_count int,
  focus text,
  notes text,
  feed_memo text,
  feed_items jsonb not null default '[]'::jsonb,
  days jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_programs_farm_id on programs(farm_id);

-- 기존 배포본용 컬럼 추가: 프로그램의 축종·품종
-- (품종을 알아야 일령별 목표 온·습도를 매뉴얼에서 찾아 보여줄 수 있다)
alter table programs add column if not exists species text;
alter table programs add column if not exists breed text;

-- 사육동수·마릿수: 프로그램 저장 시 입추(batches)를 자동으로 만들거나 갱신하는 데 쓴다
alter table programs add column if not exists houses int;
alter table programs add column if not exists bird_count int;

-- 기존 배포본에 이미 programs 테이블이 있을 경우를 위한 컬럼 추가
alter table programs add column if not exists placement_date date;

-- ─────────────────────────────────────────────────────────────────────────
-- 입추(사육배치) 관리 — 신규
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists batches (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms(id) on delete restrict,
  program_id uuid references programs(id) on delete set null,
  program_name_snapshot text,
  house text,
  placement_date date not null,
  bird_count int,
  status text not null default 'active' check (status in ('active','completed')),
  end_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_batches_farm_id on batches(farm_id);
create index if not exists idx_batches_status on batches(status);

-- 기존 배포본에 이미 batches 테이블이 있을 경우를 위한 컬럼 추가
-- (동별 축종/품종 — 대시보드 사양표준 요약 카드가 품종으로 육종회사 매뉴얼을 조회하는 데 필요)
alter table batches add column if not exists species text;
alter table batches add column if not exists breed text;

-- ─────────────────────────────────────────────────────────────────────────
-- 투약 이력 기록(실적) — 신규
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists medication_logs (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references batches(id) on delete cascade,
  log_date date not null default current_date,
  program_day int,
  drug_id uuid references drugs(id) on delete set null,
  drug_name_text text,
  vaccine_id uuid references vaccines(id) on delete set null,
  vaccine_name_text text,
  dose_note text,
  administered_by_email text,
  note text,
  created_at timestamptz not null default now(),
  constraint medication_logs_has_content check (drug_name_text is not null or vaccine_name_text is not null)
);

create index if not exists idx_medlogs_batch_id on medication_logs(batch_id);
create index if not exists idx_medlogs_drug_id on medication_logs(drug_id);
create index if not exists idx_medlogs_log_date on medication_logs(log_date);

-- 기존 배포본에 이미 medication_logs 테이블이 있을 경우를 위한 컬럼 추가
-- ("투약상담 및 처방" — 상담 중 진단한 질병을 기록. 투약 없이 진단만 한 상담도
--  기록할 수 있도록 기존 "약품 또는 백신 필수" 제약을 완화한다)
alter table medication_logs add column if not exists disease text;
alter table medication_logs drop constraint if exists medication_logs_has_content;
alter table medication_logs add constraint medication_logs_has_content
  check (drug_name_text is not null or vaccine_name_text is not null or disease is not null or note is not null);

-- "진료기록"(구 투약상담) 부검사진 — Storage 객체 경로 배열만 저장한다. 서명 URL은
-- 시간이 지나면 만료되므로 저장해두지 않고, 화면에 표시할 때마다 그때그때 새로 발급한다.
alter table medication_logs add column if not exists necropsy_photos jsonb not null default '[]'::jsonb;

-- 계획된 날에 실제로 투약했는지(true) 아니면 판단해서 건너뛰었는지(false).
-- 기존 기록은 모두 "실제 투약한 것"만 남겼으므로 default true가 맞다.
-- 미투약도 기록으로 남겨야 "아직 기록 안 함"과 구분되고, 이행률에서도 빠진다.
alter table medication_logs add column if not exists administered boolean not null default true;

-- 투약상담 및 처방의 진료기록은 입추를 고르지 않고 농장만으로도 저장할 수 있다.
-- 그런 기록은 batch_id가 비고 farm_id에 농장을 둔다(입추가 있는 기록은 농장을 입추에서 찾는다).
-- 농장을 지워도 진료기록은 남기도록 set null로 둔다.
alter table medication_logs add column if not exists farm_id uuid references farms(id) on delete set null;
alter table medication_logs alter column batch_id drop not null;
create index if not exists idx_medlogs_farm_id on medication_logs(farm_id);

-- 부검사진 Storage 버킷 — 비공개(로그인한 사용자만), 나머지 테이블과 동일한
-- "공유 워크스페이스" RLS 모델(authenticated면 전체 읽기/쓰기 허용)을 그대로 따른다.
-- public 버킷으로 만들지 않는 이유: 부검사진은 URL만 알면 로그인 없이도 누구나 볼 수
-- 있게 되는 게 부적절한 민감 데이터라서, 다른 테이블처럼 인증된 사용자만 접근하게 한다.
insert into storage.buckets (id, name, public)
values ('necropsy-photos', 'necropsy-photos', false)
on conflict (id) do nothing;

drop policy if exists "necropsy_photos_authenticated_access" on storage.objects;
create policy "necropsy_photos_authenticated_access"
on storage.objects for all
to authenticated
using (bucket_id = 'necropsy-photos')
with check (bucket_id = 'necropsy-photos');

-- ─────────────────────────────────────────────────────────────────────────
-- 처방전 (수의사법 시행규칙 [별지 제10호서식]) — 신규
--
-- prescription_products: 처방전 발급 시 선택하는 제품 마스터(성분/휴약기간/
--   사용목적/사용량/분류/용법이 구조화되어 있어야 서식 자동완성이 가능하므로
--   기존 drugs 테이블과 별도로 둔다).
-- prescriptions: 발급대장. 발급 시점의 농장/제품 정보를 스냅샷으로 저장해
--   이후 농장·제품 정보가 바뀌어도 이미 발급된 처방전 내용은 변하지 않는다.
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists prescription_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  ingredient text,
  withdrawal_days int,
  purpose text,
  dose_amount text,
  category text not null default '액상',
  usage_method text not null default '음수',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- items 원소 형태: { productId:uuid|null, productName:text, ingredient:text,
--   usageMethod:text, purpose:text, withdrawalDays:int|null, days:int,
--   quantity:number, expiryDate:date|null, note:text|null }
-- 원본 서식의 처방내역/판매내역 표가 4행이므로 한 처방전에 최대 4개 품목을 담는다.
create table if not exists prescriptions (
  id uuid primary key default gen_random_uuid(),
  issue_no bigint generated always as identity,
  issue_date date not null default current_date,
  valid_until date generated always as ((issue_date + interval '1 year')::date) stored,
  scope text not null default 'group' check (scope in ('individual','group')),
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  owner_snapshot text,
  phone_snapshot text,
  owner_birth_snapshot date,
  animal_type_snapshot text,
  head_count_snapshot int,
  barn_range_snapshot text,
  items jsonb not null default '[]'::jsonb,
  issued_by_email text,
  created_at timestamptz not null default now()
);

create index if not exists idx_prescriptions_farm_id on prescriptions(farm_id);
create index if not exists idx_prescriptions_issue_date on prescriptions(issue_date);
-- 처방 수의사 서명(이동승인서·부검소견서와 같은 방식). sign_mode: 'sign'(손 서명 — signature에 PNG data URL) |
-- 'seal'(도장 — 병원 직인 그림 img/rx-stamp-hospital.png). null은 예전 건(=도장, 원래 찍히던 대로).
-- 판매 약사 도장(img/rx-stamp-pharmacist.png)은 다른 사람의 것이라 여기에 해당하지 않는다(늘 그대로 찍는다).
alter table prescriptions add column if not exists signature text;
alter table prescriptions add column if not exists sign_mode text;

-- 기존 배포본에 이미 prescriptions 테이블이 있을 경우를 위한 컬럼 추가/마이그레이션
-- (유효기간 = 발급일로부터 1년, DB가 항상 자동으로 계산/저장 / 품목을 단일 컬럼에서
--  items 배열로 옮겨 한 처방전에 여러 제품을 담을 수 있게 함)
alter table prescriptions add column if not exists valid_until date generated always as ((issue_date + interval '1 year')::date) stored;
alter table prescriptions add column if not exists items jsonb not null default '[]'::jsonb;
do $$
begin
  if exists (select 1 from information_schema.columns where table_name = 'prescriptions' and column_name = 'product_name_snapshot') then
    update prescriptions set items = jsonb_build_array(jsonb_build_object(
        'productId', product_id, 'productName', product_name_snapshot, 'ingredient', ingredient_snapshot,
        'usageMethod', usage_method_snapshot, 'purpose', purpose_snapshot, 'withdrawalDays', withdrawal_days_snapshot,
        'days', days, 'quantity', quantity, 'expiryDate', expiry_date, 'note', note
      ))
      where items = '[]'::jsonb and product_name_snapshot is not null;
    alter table prescriptions drop column product_id;
    alter table prescriptions drop column product_name_snapshot;
    alter table prescriptions drop column ingredient_snapshot;
    alter table prescriptions drop column usage_method_snapshot;
    alter table prescriptions drop column purpose_snapshot;
    alter table prescriptions drop column withdrawal_days_snapshot;
    alter table prescriptions drop column days;
    alter table prescriptions drop column quantity;
    alter table prescriptions drop column expiry_date;
    alter table prescriptions drop column note;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────
-- 닭 임상평가 (SCS + 확장 임상평가 종합평가표)
--
-- 농장 방문 시 개체 단위로 기록한다. 원본 종합평가표(닭_임상평가_SCS_종합평가표.xlsx)의
-- 구조를 그대로 옮긴 것으로, 채점 항목 정의와 계산식은 js/clinicalAssessment.js에 있다.
--
--   scs      : { tailPosition:0|1|null, headPosition:…, … } 7개 항목, null = 미상
--   clinical : { activity:0-3, gait:0-3, … } 13개 항목, 합계 0–34
--   SI = scs_score ÷ 7 × 100,  CI = clinical_score ÷ 34 × 100,  DI = SI×0.4 + CI×0.6
--
-- 점수/등급을 컬럼으로도 저장하는 이유: 평가 시점의 판정을 그대로 남기기 위함이다.
-- 나중에 채점 기준이 바뀌어도 과거 기록의 판정이 소급해서 달라지면 안 된다.
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists clinical_assessments (
  id uuid primary key default gen_random_uuid(),
  assessed_at date not null default current_date,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  batch_id uuid references batches(id) on delete set null,
  subject_id text,
  house text,
  age_days int,
  temperature_c numeric(4,1),
  humidity_pct numeric(4,1),
  scs jsonb not null default '{}'::jsonb,
  clinical jsonb not null default '{}'::jsonb,
  scs_score int not null default 0,
  scs_unknown int not null default 0,
  clinical_score int not null default 0,
  si numeric(5,1) not null default 0,
  ci numeric(5,1) not null default 0,
  di numeric(5,1) not null default 0,
  grade text not null default '저위험',
  urgent_flags jsonb not null default '[]'::jsonb,
  notes text,
  assessed_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 이미 clinical_assessments를 만든 배포본을 위한 컬럼 추가
-- (계군 연결 = batch_id, 계사 습도 = humidity_pct)
--
-- 반드시 아래 create index보다 먼저 와야 한다. 테이블이 이미 있으면 위의
-- "create table if not exists"가 통째로 건너뛰어져 새 컬럼이 생기지 않는데,
-- 그 상태에서 batch_id에 인덱스를 걸면 42703(column does not exist)로 죽는다.
alter table clinical_assessments add column if not exists batch_id uuid references batches(id) on delete set null;
alter table clinical_assessments add column if not exists humidity_pct numeric(4,1);

create index if not exists idx_clinical_assessments_farm_id on clinical_assessments(farm_id);
create index if not exists idx_clinical_assessments_assessed_at on clinical_assessments(assessed_at);
create index if not exists idx_clinical_assessments_batch_id on clinical_assessments(batch_id);

drop trigger if exists trg_clinical_assessments_updated_at on clinical_assessments;
create trigger trg_clinical_assessments_updated_at before update on clinical_assessments
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- 농장 구서작업 컨설팅 평가 (구서 감사표 20항목)
--
-- 원본: 농장_구서작업_컨설팅_평가표.xlsx. 항목 정의와 계산식은 js/rodentControl.js에 있다.
--   scores   : { 'R-01': 0|1|2|3, ... } 0=적합 1=부분개선 2=부적합 3=긴급
--   evidence : { 'R-01': '관찰 메모', ... } 점수 1 이상인 항목의 현장 증거
--   가중위험도(%) = Σ(점수 × 중요도) ÷ Σ(3 × 중요도) × 100
--
-- 임상평가와 같은 이유로 점수·등급을 컬럼으로도 저장한다. 나중에 채점 기준이나
-- 항목이 바뀌어도 그때 농장주에게 전달한 보고서의 판정이 소급해 달라지면 안 된다.
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists rodent_assessments (
  id uuid primary key default gen_random_uuid(),
  assessed_at date not null default current_date,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  scores jsonb not null default '{}'::jsonb,
  evidence jsonb not null default '{}'::jsonb,
  risk_score int not null default 0,
  max_score int not null default 0,
  risk_pct numeric(5,1) not null default 0,
  grade text not null default '양호',
  critical_count int not null default 0,
  area_scores jsonb not null default '{}'::jsonb,
  notes text,
  assessed_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_rodent_assessments_farm_id on rodent_assessments(farm_id);
create index if not exists idx_rodent_assessments_assessed_at on rodent_assessments(assessed_at);

drop trigger if exists trg_rodent_assessments_updated_at on rodent_assessments;
create trigger trg_rodent_assessments_updated_at before update on rodent_assessments
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- 공수의 업무 1: 출하전검사(AI 시료채취 내역서)
--
-- 원본: AI-출하전검사.xlsx의 「의뢰서식」 시트 + 「2026_정밀검사대장」 시트.
-- 서식 한 장이 곧 한 농장 방문분이고, 동(사육사)별 채취 내역은 줄 수가 들쭉날쭉해
-- rows(jsonb) 배열로 담는다(투약 프로그램의 days와 같은 이유).
--
-- rows 원소 형태: { house:text, breed:text, count:int, ageDays:int, deadCount:int,
--   clinical:text, env:int, trachea:int, cloaca:int, feces:int, carcass:int, note:text }
--   env=환경, trachea=인후두, cloaca=총배설강, feces=분변, carcass=폐사체 채취 점수
--
-- 농장 정보를 스냅샷으로 함께 남기는 이유는 처방전과 같다 — 농장 등록 정보가
-- 나중에 바뀌어도 이미 제출한 서식의 내용은 그대로여야 한다.
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists pre_shipment_inspections (
  id uuid primary key default gen_random_uuid(),
  doc_no text,
  purpose text not null default '출하전검사',
  sampled_at date not null default current_date,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  owner_snapshot text,
  address_snapshot text,
  phone_snapshot text,
  scale int,
  house_count int,
  species text,
  breed text,
  housing_type text,
  ship_date date,
  ship_houses text,
  ship_count int,
  age_days int,
  etc_note text,
  rows jsonb not null default '[]'::jsonb,
  sampler_org text,
  sampler_title text,
  sampler_name text,
  sampler_phone text,
  request_org text,
  requested_at date,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pre_shipment_farm_id on pre_shipment_inspections(farm_id);
create index if not exists idx_pre_shipment_sampled_at on pre_shipment_inspections(sampled_at);

drop trigger if exists trg_pre_shipment_updated_at on pre_shipment_inspections;
create trigger trg_pre_shipment_updated_at before update on pre_shipment_inspections
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- 공수의 업무 2: 이동승인서(검사증명서 · 가금류 이동 승인서)
--
-- 원본: AI-이동승인서.xlsx의 「이동승인서출력」(일반)과 「종계장이동승인서」(종계장)
-- 두 서식 + 월별 발급대장 시트. 두 서식은 칸 대부분이 같고 아래 세 줄만 다르다:
--   일반   : 시료채취일 · 정밀검사 결과 / 출하처 · 반출일 / 일령 · 운송인 성명
--   종계장 : 정밀검사 16·36·56주령 실시여부 / 출하수수 · MG백신 / 운송인(구매자) · 전화
-- 그래서 테이블은 하나로 두고 form_type으로 나눈다(칸이 비면 그 서식에서 안 쓰는 칸).
--
-- 발급번호는 "제 26-3 - 45 호"처럼 시군에서 내려온 문서번호 체계라 DB가 채번하지
-- 않는다. 앞자리(26-3)와 일련번호(45)를 나눠 받아 다음 발급 때 +1을 제안만 한다.
--
-- clinical_signs 원소: '사료섭취감소' | '침울' | '설사' | '호흡기증상' | '안면부종' | '청색증'
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists move_permits (
  id uuid primary key default gen_random_uuid(),
  form_type text not null default 'general' check (form_type in ('general','breeder')),
  doc_no_prefix text,
  doc_no_serial int,
  issue_date date not null default current_date,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  owner_snapshot text,
  address_snapshot text,
  phone_snapshot text,
  owner_birth_snapshot text,
  head_count int,
  clinical_signs jsonb not null default '[]'::jsonb,
  dead_count int,
  laying_rate numeric(5,1),
  clinical_result text not null default '정상',
  sampling_date date,
  test_result text,
  test_16w boolean not null default false,
  test_36w boolean not null default false,
  test_56w boolean not null default false,
  mg_vaccine text,
  ship_to text,
  ship_count int,
  release_date date,
  vehicle_no text,
  species text,
  breed text,
  age_label text,
  carrier_name text,
  carrier_phone text,
  note text,
  issued_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_move_permits_farm_id on move_permits(farm_id);
create index if not exists idx_move_permits_issue_date on move_permits(issue_date);

-- 빈 양식: 발급일을 비워 두고(인쇄물에 「    년   월   일」로 나와 손으로 적는다) 저장할 수 있게 한다.
alter table move_permits alter column issue_date drop not null;
-- 확인자 서명(입식신고·출하대장과 같은 방식). sign_mode: 'sign'(손 서명 — signature에 PNG data URL) |
-- 'seal'(도장 — 병원 직인 그림 img/rx-stamp-hospital.png). null은 예전 건(=도장, 원래 찍히던 대로).
alter table move_permits add column if not exists signature text;
alter table move_permits add column if not exists sign_mode text;

drop trigger if exists trg_move_permits_updated_at on move_permits;
create trigger trg_move_permits_updated_at before update on move_permits
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- 운송인 명단: 이동승인서 발급 시 운송인 성명을 입력하면 차량번호·전화번호를 불러오는 용도.
-- 같은 사람이 차량을 여러 대 쓸 수 있어 (성명, 차량번호)가 한 줄이다.
-- 초기 명단은 이동승인서 화면의 "운송인 명단 불러오기"로 엑셀을 올려 채운다.
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists carriers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  vehicle_no text not null default '',
  phone text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, vehicle_no)
);

drop trigger if exists trg_carriers_updated_at on carriers;
create trigger trg_carriers_updated_at before update on carriers
  for each row execute function set_updated_at();


-- ─────────────────────────────────────────────────────────────────────────
-- 공수의 업무 3: 산란성계 출하대장 (AI노계출하.xlsx 「검사의뢰서」 시트 —
-- 산란성계 농장 출하전 정밀검사 의뢰서)
--
-- 항목 1~10 중 6(시료종류 및 수량)·7(검사항목)·10(기타사항)은 매번 같은 문구라
-- 입력칸 없이 js/henShipment.js에 고정 문구로 박아 두고 인쇄만 한다. 축종(항목1)도
-- 이 서식 자체가 산란성계 전용이라 "산란계"로 고정, 컬럼을 두지 않는다.
--
-- 발급번호는 "yy-03-순차번호"(예: 26-03-31) 형식으로 이 앱이 채번한다(같은 연도
-- 안에서 순차 증가 — move_permits처럼 시군 문서번호 체계를 그대로 받는 게 아니라
-- 이 서식만의 자체 번호라 DB가 채번해도 된다).
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists hen_shipments (
  id uuid primary key default gen_random_uuid(),
  doc_no text,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  owner_snapshot text,
  address_snapshot text,
  phone_snapshot text,
  ship_count int,
  ship_week int,
  ship_date text,
  slaughterhouse text,
  reexam boolean not null default false,
  applied_at date not null default current_date,
  request_org text,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_hen_shipments_farm_id on hen_shipments(farm_id);
create index if not exists idx_hen_shipments_applied_at on hen_shipments(applied_at);

drop trigger if exists trg_hen_shipments_updated_at on hen_shipments;
create trigger trg_hen_shipments_updated_at before update on hen_shipments
  for each row execute function set_updated_at();

-- 농장주 서명(입식신고와 같은 방식). signature = 손 서명 또는 농장주 이름 도장 PNG(data URL),
-- sign_mode: 'sign'(손 서명) | 'seal'(도장). 둘 다 비어 있는 예전 건은 출력할 때 농장주 이름으로 도장을 찍는다.
alter table hen_shipments add column if not exists signature text;
alter table hen_shipments add column if not exists sign_mode text;

-- ─────────────────────────────────────────────────────────────────────────
-- placement_reports — 공수의 업무: 입식신고
-- 「가축전염병 예방법 시행규칙 [별지 제5호의2서식] 가축(닭ㆍ오리)의 입식 사전 신고서」 한 장 = 한 행.
-- 앞쪽(신고인·신고 내용·서명)과 뒤쪽(소독설비·방역시설 점검표·개인정보 동의서)을 함께 담는다.
-- 신고인 정보는 신고 당시 값을 스냅샷으로 남긴다(농장 등록 정보가 바뀌어도 제출한 서류는 그대로).
--   placement_dates : 입식 예정일 목록 [{"date":"2026-11-26","count":20000}, ...] (count는 없을 수 있음)
--   checklist       : 뒤쪽 점검표 {"vehicle":{"i":true,"q":1,"w":true}, ...}
--                     (i=설치 여부, q=설치 대수, w=정상 작동. 없는 항목은 앱이 "여·1대·여"로 본다)
--   signature       : 신고인 서명 PNG(data URL). 없으면 서명칸이 빈 채로 인쇄된다.
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists placement_reports (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  owner_snapshot text,
  phone_snapshot text,
  address_snapshot text,
  species text,
  current_scale text,
  placement_count int,
  placement_age text,
  placement_dates jsonb not null default '[]'::jsonb,
  facility_houses int,
  facility_area numeric,
  rearing_type text,
  ship_plan text,
  supplier_rep text,
  supplier_phone text,
  supplier_address text,
  integrator_rep text,
  integrator_phone text,
  integrator_address text,
  disinfect_ok boolean not null default true,
  quarantine_ok boolean not null default true,
  working_ok boolean not null default true,
  checklist jsonb not null default '{}'::jsonb,
  report_date date not null default current_date,
  recipient text,
  signer_name text,
  signature text,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- sign_mode: 'sign'(손 서명) | 'seal'(도장 — 신고인 이름으로 만든 빨간 도장 그림). null은 예전 건(=손 서명).
-- 어느 쪽이든 그림은 signature에 PNG로 들어가고, 인쇄 때 「(서명 또는 인)」 위에 겹쳐 찍힌다.
alter table placement_reports add column if not exists sign_mode text;

create index if not exists idx_placement_reports_farm_id on placement_reports(farm_id);
create index if not exists idx_placement_reports_report_date on placement_reports(report_date);

drop trigger if exists trg_placement_reports_updated_at on placement_reports;
create trigger trg_placement_reports_updated_at before update on placement_reports
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- necropsy_reports — 공수의 업무: 부검소견서(검안서).
-- 원본 엑셀의 「발급대장」 한 줄 = 이 표의 한 행. 서식의 1~8번 항목
-- (농장명·축종 / 이름·전화 / 주소 / 방문일 / 농장상황 / 부검소견 / 최종소견 / 처방)과 발급일을 담는다.
-- 농장 정보는 발급 당시 값을 스냅샷으로 남긴다(농장 등록 정보가 바뀌어도 발급한 서류는 그대로).
-- issuer_* 는 처음에 발급자 주소·팩스·이메일을 건마다 저장하던 칸으로, 지금은 고정값을 써서 사용하지 않는다(남겨 둬도 무방).
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists necropsy_reports (
  id uuid primary key default gen_random_uuid(),
  doc_no text,
  visit_date date not null default current_date,
  issue_date date,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  owner_snapshot text,
  phone_snapshot text,
  address_snapshot text,
  species text,
  farm_status text,
  findings text,
  final_opinion text,
  prescription text,
  issuer_address text,
  issuer_fax text,
  issuer_email text,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_necropsy_reports_farm_id on necropsy_reports(farm_id);
create index if not exists idx_necropsy_reports_visit_date on necropsy_reports(visit_date);
-- 발급자 서명(이동승인서와 같은 방식). sign_mode: 'sign'(손 서명 — signature에 PNG data URL) |
-- 'seal'(도장 — 병원 직인 그림 img/rx-stamp-hospital.png). null은 예전 건(=도장, 원래 찍히던 대로).
alter table necropsy_reports add column if not exists signature text;
alter table necropsy_reports add column if not exists sign_mode text;

drop trigger if exists trg_necropsy_reports_updated_at on necropsy_reports;
create trigger trg_necropsy_reports_updated_at before update on necropsy_reports
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- 텔레그램 일령 알림에서 뺄 계군(program) 목록.
--
-- scripts/send_daily_age.py가 매일 알림을 보내기 전에, 같은 텔레그램 채팅방으로
-- 들어온 새 메시지를 확인해 이 표에 넣거나(제외) 뺀다(포함/복원). 사용법은
-- 그 스크립트 상단 주석 참고.
--
-- farm_name(문자열)이 아니라 program_id로 건다 — 소래축산처럼 한 농장주가
-- 여러 계군(평사/부화/오골계/용미 등)을 같은 농장명으로 동시에 운영하는 경우가
-- 있어서, 이름만으로 제외하면 그중 하나만 빼려던 게 전부 조용해진다. 그리고
-- program_id를 쓰면 "이 계군이 끝난 뒤 같은 농장명으로 새로 시작한 다음 계군"이
-- 예전 제외를 물려받지 않는다(문자열 매칭이면 물려받아 버린다). 대신 텔레그램
-- 명령에서 어느 계군인지는 이름(접두어)과 그 순간의 일령으로 찾아 program_id로
-- 바꿔 저장한다 — "풍천27"처럼 숫자를 붙이면 그 일령의 계군을 콕 집고, 그 농장에
-- 계군이 하나뿐이면 숫자 없이 이름만 보내도 된다.
--
-- 다른 테이블과 달리 이 표는 farm-pro 앱(로그인한 사용자)에게 전혀 노출하지
-- 않는다 — RLS는 켜두되 정책을 하나도 안 걸어서(default deny) anon/authenticated
-- 양쪽 다 막고, 오직 service_role 키를 쓰는 그 스크립트만 접근하게 한다.
--
-- (이전 버전은 farm_name을 기본키로 썼다. 그 구조로 이미 만들어져 있으면 새로
-- 만든다 — 텔레그램으로 등록해본 지 얼마 안 돼 보존할 실데이터가 없다시피 해서,
-- 지우지 않고 이름만 비켜두는 정도로 충분하다.)
do $$
begin
  if to_regclass('public.telegram_notify_exclusions') is not null
     and not exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'telegram_notify_exclusions' and column_name = 'program_id'
     )
  then
    alter table telegram_notify_exclusions rename to telegram_notify_exclusions_old_by_name;
  end if;
end $$;

create table if not exists telegram_notify_exclusions (
  program_id uuid primary key references programs(id) on delete cascade,
  farm_name_snapshot text not null,
  created_at timestamptz not null default now()
);
alter table telegram_notify_exclusions enable row level security;

-- ─────────────────────────────────────────────────────────────────────────
-- 공수의 보고서 (여비청구서/활동수당·근무상황보고서·예찰내역·예찰일지·출장일지·
-- 일자별 근무내용)
--
-- vet_report_entries — "입력대장"의 자리를 대신하는 방문 기록 한 줄 = 하루 한 건의
-- 농장 방문. 원본 엑셀은 "시작일 + 1~30 일련번호"로 날짜를 계산했지만 여기서는
-- 방문일을 직접 날짜로 받는다(일련번호가 밀리면 날짜가 다 틀어지는 문제가 없다).
-- farm_id로 농장을 고르면 주소·축종·사육규모는 farms 테이블에서 그대로 가져오므로
-- 입력칸이 없다 — 다만 그 값이 나중에 농장 정보가 바뀌어도 그 시점 그대로 보이도록
-- (다른 공수의 서식들과 같은 이유로) snapshot 컬럼에 같이 남겨둔다.
--
-- vet_office_info — 청구서에 들어가는 공수의 개인정보(주민등록번호·계좌번호 포함).
-- 이 저장소는 퍼블릭이라 처방전의 RX_CLINIC처럼 js 소스에 박아두면 그대로 공개
-- 배포되므로, 로그인한 사용자만 읽을 수 있는 이 표 하나(단일 행, id=true)에만 둔다.
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists vet_report_entries (
  id uuid primary key default gen_random_uuid(),
  visit_date date not null,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text,
  owner_snapshot text,
  address_snapshot text,
  species_snapshot text,
  scale_snapshot int,
  content text not null default '',
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_vet_report_entries_visit_date on vet_report_entries(visit_date);
create index if not exists idx_vet_report_entries_farm_id on vet_report_entries(farm_id);

-- 일자별 근무내용의 "관련자료" 사진: necropsy-photos 버킷의 vet-daily/<기록id>/ 아래에 올리고, 올린 순서대로 경로를 담는다.
alter table vet_report_entries add column if not exists photos jsonb not null default '[]'::jsonb;
-- 예찰내용이 "이동승인서 발급"인 날: 일자별 근무내용 관련자료(이동승인서 서식)의 운송인 성명·운송차량 번호.
-- 나머지 칸은 농장 등록 정보(그날 실제 발급한 이동승인서가 있으면 그 값)로 채우고, 이 둘만 따로 입력한다.
alter table vet_report_entries add column if not exists carrier_name text;
alter table vet_report_entries add column if not exists vehicle_no text;

drop trigger if exists trg_vet_report_entries_updated_at on vet_report_entries;
create trigger trg_vet_report_entries_updated_at before update on vet_report_entries
  for each row execute function set_updated_at();

create table if not exists vet_office_info (
  id boolean primary key default true,
  clinic_name text, vet_name text, license_no text,
  address text, resident_no text,
  bank_name text, bank_account text,
  travel_fee_per_visit int not null default 20000,
  monthly_activity_allowance int,
  updated_at timestamptz not null default now(),
  constraint vet_office_info_singleton check (id)
);

-- 근무상황보고서 "4. 기타실적"에 직접 입력해 저장한 추진실적 문구(항목 번호 → 문구 배열)
alter table vet_office_info add column if not exists work_etc_options jsonb not null default '{}'::jsonb;

drop trigger if exists trg_vet_office_info_updated_at on vet_office_info;
create trigger trg_vet_office_info_updated_at before update on vet_office_info
  for each row execute function set_updated_at();

-- 공수의 보고서 월별 저장본: 근무상황보고서·예찰내역·예찰일지·출장일지·일자별 근무내용(청구서 제외)을
-- 인쇄할 때마다 (년월, 종류)별로 한 벌씩 저장한다. html은 인쇄된 보고서 본문이고, meta는 다시 채울 값
-- (근무상황보고서의 4. 기타실적 선택 등)과 표시용 메모다.
create table if not exists vet_saved_reports (
  id uuid primary key default gen_random_uuid(),
  ym text not null,
  kind text not null check (kind in ('work','patrol','diary','trip','daily')),
  html text not null,
  meta jsonb not null default '{}'::jsonb,
  saved_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ym, kind)
);

drop trigger if exists trg_vet_saved_reports_updated_at on vet_saved_reports;
create trigger trg_vet_saved_reports_updated_at before update on vet_saved_reports
  for each row execute function set_updated_at();

-- 공수의 보고서 › 사진자료실 (js/vetPhotos.js): 농장에서 찍은 사진을 촬영일·농장·분류·내용과 함께 모아 두고,
-- 보고서(사진대지 등)에 골라 쓴다. 분류는 부검·간이키트·환경·기타가 기본이고, 직접 입력한 분류도 그대로 저장돼
-- 다음부터 선택 목록에 나온다(별도 분류 표 없이 이 표의 category 값을 모은다).
-- 파일은 necropsy-photos 버킷의 vet-library/YYYY-MM/ 아래에 인쇄용(긴 변 1600px, path)과 목록용 미리보기
-- (긴 변 480px, thumb_path) 두 벌로 둔다. 일자별 근무내용 관련자료(vet_report_entries.photos)와 같은 버킷이라
-- 이 경로를 그쪽 사진 목록에 그대로 넣어 쓸 수 있다.
create table if not exists vet_photos (
  id uuid primary key default gen_random_uuid(),
  taken_date date not null,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text,
  owner_snapshot text,
  category text not null default '기타',
  caption text,
  path text not null,
  thumb_path text,
  file_name text,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_vet_photos_taken_date on vet_photos(taken_date);
create index if not exists idx_vet_photos_farm_id on vet_photos(farm_id);
create index if not exists idx_vet_photos_category on vet_photos(category);

drop trigger if exists trg_vet_photos_updated_at on vet_photos;
create trigger trg_vet_photos_updated_at before update on vet_photos
  for each row execute function set_updated_at();

-- 사진자료실 사진마다 다는 코멘트(여러 사람이 여러 개). 사진 행에 배열로 넣지 않고 따로 두어, 두 사람이 동시에
-- 달아도 서로 덮어쓰지 않게 한다. 사진을 지우면 코멘트도 같이 지워진다.
create table if not exists vet_photo_comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references vet_photos(id) on delete cascade,
  body text not null,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_vet_photo_comments_photo_id on vet_photo_comments(photo_id);

drop trigger if exists trg_vet_photo_comments_updated_at on vet_photo_comments;
create trigger trg_vet_photo_comments_updated_at before update on vet_photo_comments
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- 데이터: 약품 거래명세표 (농장에 약품을 전달할 때 주는 거래명세표를 사진으로 찍어 읽어 둔 기록)
--
-- 명세표 사진을 브라우저에서 글자 인식(OCR)해 거래일·농장·품목 줄을 뽑고, 사람이 확인한 뒤 저장한다.
-- 농장은 명세표에 적힌 이름·주소·전화로 등록 농장을 찾아 farm_id로 잇고, 그 농장의 이름·농장주·주소·
-- 전화를 스냅샷으로 남긴다(명세표 인쇄 이름 "이천농장(백석)"은 printed_farm_name에 따로 둔다).
-- items 원소: { name: 품목, spec: 규격(1L 등), kind: 구분(보조/처방 등), qty: 수량, unitPrice: 단가, amount: 공급가액 }
-- 사진은 necropsy-photos 버킷의 statements/ 아래에 두고 경로를 image_path에 둔다.
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists drug_statements (
  id uuid primary key default gen_random_uuid(),
  trade_date date not null default current_date,
  farm_id uuid references farms(id) on delete set null,
  farm_name_snapshot text not null,
  owner_snapshot text,
  address_snapshot text,
  phone_snapshot text,
  printed_farm_name text,
  items jsonb not null default '[]'::jsonb,
  total_amount numeric,
  memo text,
  image_path text,
  ocr_text text,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 명세표에 적힌 최종 잔액(외상 잔액). 없으면 화면이 저장된 인식 글자(ocr_text)에서 읽어 보여 준다.
alter table drug_statements add column if not exists balance_amount numeric;

-- 명세표 한 건이 여러 쪽이면 1쪽 사진은 image_path, 2쪽부터의 사진 경로는 여기에 순서대로 둔다(["statements/….jpg", …]).
-- null이면 사진 1장짜리(예전 건 포함).
alter table drug_statements add column if not exists extra_image_paths jsonb;

create index if not exists idx_drug_statements_farm_id on drug_statements(farm_id);
create index if not exists idx_drug_statements_trade_date on drug_statements(trade_date);

drop trigger if exists trg_drug_statements_updated_at on drug_statements;
create trigger trg_drug_statements_updated_at before update on drug_statements
  for each row execute function set_updated_at();

-- 처방전용 제품 마스터 초기 데이터 (이미 같은 이름의 제품이 있으면 건너뜀)
insert into prescription_products (name, ingredient, withdrawal_days, purpose, dose_amount, category, usage_method)
select v.name, v.ingredient, v.withdrawal_days, v.purpose, v.dose_amount, v.category, v.usage_method
from (values
  ('독시돈액', 'Doxycydine hyclate Hydrate', 10, '대장균증치료', '1L', '액상', '음수'),
  ('ABBNE', 'ABBNE oil Vaccine', 0, '예방백신', '0.5cc', '백신', '근육'),
  ('챔프', 'Ampiciline hydrate 200g', 3, '괴사성장염치료', null, '액상', '음수'),
  ('암피파워', 'Ampicillin hydrate 100g
Colistin sulfate 250 miu', 7, '괴사성장염 및 대장균증치료', null, '액상', '음수'),
  ('암피포스', 'Ampicillin hydrate 200g', 3, '괴사성장염치료', null, '액상', '음수'),
  ('더블암피', 'Ampicilline hydrate 200g', 3, '괴사성장염치료', null, '액상', '음수'),
  ('암프롤', 'Amprolium HCl 200g', 1, '콕시듐증치료', null, '액상', '음수'),
  ('카프란200액', 'Apramycin 200g', 14, '대장균증치료', '1L', '액상', '음수'),
  ('베타맥스', 'Betaine, Vitamin C,
Mg, NaCl, Na, K, Glucose', 0, '탈수증 및 괴사성장염의 치료', null, '액상', '음수'),
  ('콜리틴액', 'Colistin Sulfate 5억IU', 0, '대장균증치료', '1L', '액상', '음수'),
  ('마스타콕스', 'Declazuril 25g', 5, '콕시듐증치료', null, '액상', '음수'),
  ('디크라솔', 'Declazuril 25gram', 5, '콕시듐증치료', null, '액상', '음수'),
  ('유니디크라', 'Diclazuril 25g', 5, '콕시듐증치료', null, '액상', '음수'),
  ('디클라콕스', 'Diclazuril 25gram', 5, '콕시듐증치료', null, '액상', '음수'),
  ('독시원', 'Doxycydine hyclate Hydrate 100g', 7, '대장균증치료', '1L', '액상', '음수'),
  ('엔로클리닉', 'Enrofloxacin 200g', 12, '대장균증치료', null, '액상', '음수'),
  ('엔록실', 'Enrofloxacine 200g', 12, '대장균증치료', '1L', '액상', '음수'),
  ('패트롤', 'Enrofloxacine 50g', 10, '대장균증치료', '1kg', '액상', '음수'),
  ('플로펜액200', 'Florfenicol 20%', 2, '대장균증치료', '1L', '액상', '음수'),
  ('맥스플로', 'Florfenicol 40%', 28, '대장균증치료', null, '액상', '음수'),
  ('린스코어산', 'Lincomycin HCl 22g
Spectinomycin sulfate 22g', 2, '대장균증치료', null, '액상', '음수'),
  ('린콜액', 'Lincomycin Hydrochloride 100g
Colistine sulfate 600,000,000 IU', 3, '호흡기질병치료', null, '액상', '음수'),
  ('린스펙', 'Lincomycine HCl 22g
Spectinomycin sulfate 22g', 3, '대장균증치료', null, '액상', '음수'),
  ('MG ILT', 'MG + ILT', 0, '예방백신', '1 drop', '백신', '점안'),
  ('페니마이신', 'Penicillin G potassium 80mIU
Streptomycin sulfate 120g', 12, '대장균증치료', null, '액상', '음수'),
  ('티푸스', 'SG 9R', 0, '예방백신', '0.2cc', '백신', '근육'),
  ('다원틸미로(액)', 'tilmicosin 100g', 10, '관절염치료', null, '액상', '음수'),
  ('틸미로200(액)', 'tilmicosin 200g', 10, '관절염치료', null, '액상', '음수'),
  ('비타비트', 'Vit A,D3,E', 0, '과절이상 및 영양보충', null, '액상', '음수'),
  ('이콜라이', '대장균백신', 0, '예방백신', '0.5cc', '백신', '음수'),
  ('뉴암피', '암피실린 200g', 3, '괴사성장염치료', null, '액상', '음수'),
  ('넬암피200', '암피실린20%', 3, '장염의 치료', null, '액상', '음수'),
  ('SF타이로킹', '타일로신50%', 1, '호흡기질병치료', null, '액상', '음수'),
  ('레드암피40', '암피실린 400g', 3, '대장균증 및 장염의 치료', null, '액상', '음수'),
  ('메타콜', '린코마이신 100g,
콜리스틴 6억IU', 3, '대장균증 및 마이코플라즈마병 치료', '1L', '액상', '음수'),
  ('프로암피', '암피실린 200g', 3, '괴사성장염치료', '1kg', '수용산', '음수')
) as v(name, ingredient, withdrawal_days, purpose, dose_amount, category, usage_method)
where not exists (select 1 from prescription_products p where p.name = v.name);

-- ─────────────────────────────────────────────────────────────────────────
-- updated_at 트리거 부착 (가변 테이블에만)
-- ─────────────────────────────────────────────────────────────────────────
drop trigger if exists trg_farms_updated_at on farms;
create trigger trg_farms_updated_at before update on farms
  for each row execute function set_updated_at();

drop trigger if exists trg_drugs_updated_at on drugs;
create trigger trg_drugs_updated_at before update on drugs
  for each row execute function set_updated_at();

drop trigger if exists trg_vaccines_updated_at on vaccines;
create trigger trg_vaccines_updated_at before update on vaccines
  for each row execute function set_updated_at();

drop trigger if exists trg_feeds_updated_at on feeds;
create trigger trg_feeds_updated_at before update on feeds
  for each row execute function set_updated_at();

drop trigger if exists trg_programs_updated_at on programs;
create trigger trg_programs_updated_at before update on programs
  for each row execute function set_updated_at();

drop trigger if exists trg_batches_updated_at on batches;
create trigger trg_batches_updated_at before update on batches
  for each row execute function set_updated_at();

drop trigger if exists trg_prescription_products_updated_at on prescription_products;
create trigger trg_prescription_products_updated_at before update on prescription_products
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- Row Level Security — 공유 워크스페이스 모델
-- (로그인한 사용자는 누구나 전체 데이터를 읽고 쓸 수 있음. 내부 직원용 툴을
--  전제로 한 설계이며, 계정 발급은 Supabase 대시보드에서 관리자가 직접 함)
-- ─────────────────────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['farms','drugs','vaccines','feeds','programs','batches','medication_logs','prescription_products','prescriptions','clinical_assessments','rodent_assessments','pre_shipment_inspections','move_permits','carriers','hen_shipments','necropsy_reports','vet_report_entries','vet_office_info','vet_saved_reports','drug_statements','placement_reports','vet_photos','vet_photo_comments']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists authenticated_full_access on %I', t);
    execute format(
      'create policy authenticated_full_access on %I for all to authenticated using (true) with check (true)',
      t
    );
  end loop;
end $$;

-- ─── 출하 완료 자동 문자 (supabase/functions/auto-ship-sms) ─────────────────
-- 충청농장 이번 회차 계군이 모두 35일령을 지나면 다음날 09:00(KST)에 대한가축약품으로
-- "출하 완료" 문자를 한 번 보낸다. auto_sms_log는 같은 회차를 두 번 보내지 않기 위한 기록.
-- 앱(로그인 사용자)은 읽기만 하고, 쓰기는 함수(service_role)만 한다.
create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.auto_sms_log (
  key text primary key,            -- 농장id:마지막 입추일
  farm_id uuid,
  farm_name text,
  to_number text,
  content text,
  status text not null default 'sending', -- sending | sent | failed(다음날 다시 시도)
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.auto_sms_log enable row level security;
drop policy if exists auto_sms_log_read on public.auto_sms_log;
create policy auto_sms_log_read on public.auto_sms_log for select to authenticated using (true);

-- pg_cron이 함수를 부를 때 쓰는 토큰. 값은 볼트에만 있고 함수는 아래 RPC로 대조만 한다.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'auto_ship_sms_token') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'auto_ship_sms_token', 'auto-ship-sms 함수 호출용(pg_cron)');
  end if;
end $$;

create or replace function public.auto_sms_token_ok(t text) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'auto_ship_sms_token' and decrypted_secret = t);
$$;
revoke all on function public.auto_sms_token_ok(text) from public, anon, authenticated;
grant execute on function public.auto_sms_token_ok(text) to service_role;

-- 매일 UTC 00:00 = KST 09:00
select cron.unschedule('auto-ship-sms') where exists (select 1 from cron.job where jobname = 'auto-ship-sms');
select cron.schedule('auto-ship-sms', '0 0 * * *', $job$
  select net.http_post(
    url := 'https://rigoefdhnqazacdehgqg.supabase.co/functions/v1/auto-ship-sms',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'auto_ship_sms_token')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000);
$job$);

-- ─── 육계 35일령 넘으면 사육완료 (js/batches.js computeBatchDisplayStatus 참고) ─────
-- 매일 KST 00:05에 35일령을 넘긴(36일령~) 육계 사육중 계군을 status='completed'로 바꾸고 기록한다.
-- 되돌리기: update batches set status='active' where id in (select batch_id from batch_auto_complete_log where ...);
create table if not exists public.batch_auto_complete_log (
  id bigint generated always as identity primary key,
  batch_id uuid not null,
  farm_id uuid,
  placement_date date,
  age_days int,
  prev_status text,
  changed_at timestamptz not null default now()
);
alter table public.batch_auto_complete_log enable row level security;
drop policy if exists batch_auto_complete_log_read on public.batch_auto_complete_log;
create policy batch_auto_complete_log_read on public.batch_auto_complete_log for select to authenticated using (true);

create or replace function public.auto_complete_broiler_batches() returns int
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  n int;
begin
  with changed as (
    update public.batches b set status = 'completed'
    where b.species = '육계' and b.status = 'active' and b.placement_date is not null
      and today - b.placement_date + 1 > 35
    returning b.id, b.farm_id, b.placement_date
  )
  insert into public.batch_auto_complete_log (batch_id, farm_id, placement_date, age_days, prev_status)
  select id, farm_id, placement_date, today - placement_date + 1, 'active' from changed;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.auto_complete_broiler_batches() from public, anon, authenticated;

select cron.unschedule('auto-complete-broiler-batches') where exists (select 1 from cron.job where jobname = 'auto-complete-broiler-batches');
select cron.schedule('auto-complete-broiler-batches', '5 15 * * *', 'select public.auto_complete_broiler_batches()');
