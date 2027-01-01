# Graph Report - farm-pro  (2027-01-01)

## Corpus Check
- 51 files · ~175,671 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .ico 1, .webmanifest 1)

## Summary
- 1441 nodes · 2973 edges · 66 communities (61 shown, 5 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 56 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `24934dfc`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- programs.js
- drugSearch.js
- preShipment.js
- movePermit.js
- movePermitBulk.js
- vetReport.js
- medicationLog.js
- prescriptions.js
- send_daily_age.py
- clinicalAssessment.js
- kakao.js
- app.js
- rodentControl.js
- batches.js
- breedStandards.js
- steps
- masterdata.js
- vetOfficeInfo
- henShipment.js
- renderVetSavedPanel
- dashboard.js
- sms.js
- renderVetDaily
- supabaseClient.js
- farms.js
- server.js
- schedule.js
- googleDrive.js
- vetParseLedger
- saveVetPhotos
- pbPremium.js
- auto-ship-sms/index.ts
- rxProducts.js
- necropsyReport.js
- reports.js
- vetEntriesForYm
- vetCurrentPages
- drugStatements.js
- dstEsc
- dstRunOcr
- renderDrugStatements
- dstParseOcrText
- saveDrugStatement
- dstParseBalance
- Supabase SQL 실행 규칙 (farm-pro)
- movePermitPhoto.js
- paddleOcr.js
- sms-relay — 알리고 고정 IP 중계 서버
- weather.js
- syncLayerWeightNotes
- renderPrograms
- buildProgramDayRow
- programBatchHouseLabel
- isInjectVaccine
- placementReport.js
- updateDpNote
- updateDayNote
- dstReadImage
- signature.js
- vetPhotos.js
- openProgramModal
- print.js

## God Nodes (most connected - your core abstractions)
1. `renderDrugStatements()` - 22 edges
2. `dstReadExtra()` - 21 edges
3. `openDrugStatementModal()` - 17 edges
4. `saveDrugStatement()` - 17 edges
5. `renderVetPhotos()` - 16 edges
6. `vetEntriesForYm()` - 16 edges
7. `vetDefaultYm()` - 15 edges
8. `renderPrograms()` - 15 edges
9. `openMovePermitModal()` - 14 edges
10. `dstRenderPhoto()` - 14 edges

## Surprising Connections (you probably didn't know these)
- `graphify (토큰 절약용 코드 지식 그래프)` --references--> `kakaoSendPrintPages()`  [INFERRED]
  CLAUDE.md → js/kakao.js
- `buildPrintPdf()` --indirect_call--> `mpLoadScript()`  [INFERRED]
  js/print.js → js/movePermitBulk.js
- `kakaoSendSelectedPrograms()` --indirect_call--> `buildProgramPrintHtml()`  [INFERRED]
  js/programs.js → js/print.js

## Import Cycles
- None detected.

## Communities (66 total, 5 thin omitted)

### Community 0 - "programs.js"
Cohesion: 0.11
Nodes (19): addDpDrugSlot(), addDrugSlot(), addFeedSlot(), applyCocciTestToDays(), COCCI_TEST_DAYS, collectDpDrugs(), dpDrugSlotHtml(), editingDayPlan (+11 more)

### Community 1 - "drugSearch.js"
Cohesion: 0.07
Nodes (62): attachDrugDetails(), bindDsearch(), CHOSEONG, choseongMatchIndex(), dropExportOnly(), DRUG_FORM_WHITELIST, DRUG_SPECIES, DRUG_SYMPTOM_ALIAS (+54 more)

### Community 2 - "preShipment.js"
Cohesion: 0.07
Nodes (53): addPsRow(), buildPreShipmentHtml(), buildPsExcelFile(), buildPsFeeSheet(), collectPsRows(), deleteSelectedPreShipments(), editSelectedPreShipment(), kakaoSendSelectedPreShipments() (+45 more)

### Community 3 - "movePermit.js"
Cohesion: 0.07
Nodes (60): buildMovePermitFrameHtml(), buildMovePermitHtml(), clearMpHandwriteFields(), collectMpSigns(), deleteSelectedMovePermits(), duplicateMovePermit(), duplicateSelectedMovePermit(), editSelectedMovePermit() (+52 more)

### Community 4 - "movePermitBulk.js"
Cohesion: 0.09
Nodes (39): RFC-2047, RFC-2231, RFC-822, buildMovePermitsPdf(), buildMpMime(), downloadSelectedMovePermitsPdf(), getGmailAccessToken(), issueMpBulk() (+31 more)

### Community 5 - "vetReport.js"
Cohesion: 0.07
Nodes (35): deleteSelectedVetEntries(), editSelectedVetEntry(), onVetContentSelChange(), onVetEntryFarmChange(), openVetEntryModal(), populateVetEntryFarms(), renderVetEntries(), saveVetEntry() (+27 more)

### Community 6 - "medicationLog.js"
Cohesion: 0.12
Nodes (33): dayAgeOnDate(), deleteMedicationLog(), deleteViewedConsultLog(), editViewedConsultLog(), fillMlDoseFromDrug(), isConsultLog(), loadConsultViewPhotos(), loadMlExistingPhotoUrls() (+25 more)

### Community 7 - "prescriptions.js"
Cohesion: 0.09
Nodes (40): addRxItemSlot(), buildPrescriptionHtml(), collectRxItems(), deleteRxPrescription(), deleteSelectedRxPrescriptions(), editSelectedRxPrescription(), initRxItemSlots(), onRxFarmChange() (+32 more)

### Community 8 - "send_daily_age.py"
Cohesion: 0.12
Nodes (14): add_exclusion(), candidate_line(), day_age(), extract_name_and_age(), fetch_exclusions(), fetch_programs(), find_candidates(), get_telegram_updates() (+6 more)

### Community 9 - "clinicalAssessment.js"
Cohesion: 0.13
Nodes (28): caBatchLabel(), caDraft, CLINICAL_ITEMS, CLINICAL_MAX, dayAgeOn(), deleteClinicalAssessment(), GRADE_BANDS, gradeBadgeClass() (+20 more)

### Community 10 - "kakao.js"
Cohesion: 0.10
Nodes (43): farm-pro (GitHub Pages 배포 저장소), graphify (토큰 절약용 코드 지식 그래프), Supabase SQL, 예외 — 반드시 먼저 확인받고 진행 (치명적/위험한 변경), 커밋/푸시 워크플로우 (자동, 확인 불필요), 항목을 추가·변경할 때 — 연결된 화면을 먼저 전부 찾고 한 번에 처리한다, closeKakaoReady(), fillKakaoFromProgram() (+35 more)

### Community 11 - "app.js"
Cohesion: 0.07
Nodes (43): attachAllFarmSearch(), attachAllItemSearch(), attachFarmSearch(), attachItemSearchIn(), attachSelectSearch(), boot(), closeModal(), COLLAPSIBLE_SECTIONS (+35 more)

### Community 12 - "rodentControl.js"
Cohesion: 0.16
Nodes (21): deleteRodentAssessment(), openRodentModal(), populateRodentFarmFilter(), printRodentReport(), rcDraft, renderRodentAssessments(), renderRodentInputs(), RODENT_ACTION_MATRIX (+13 more)

### Community 13 - "batches.js"
Cohesion: 0.18
Nodes (17): buildBatchEnvHtml(), computeBatchDisplayStatus(), computeDayAge(), deleteBatch(), deleteSelectedBatch(), editSelectedBatch(), isBroilerPastShipAge(), onBatchFarmChange() (+9 more)

### Community 14 - "breedStandards.js"
Cohesion: 0.10
Nodes (16): ARBORACRES_DATA, BROILER_ENV_BY_BREED, BROILER_ENV_DEFAULT, COBB500_DATA, CONSULT_BREEDS, ENV_SOURCE, HYLINE_BROWN_DATA, HYLINE_W36_DATA (+8 more)

### Community 15 - "steps"
Cohesion: 0.11
Nodes (18): SUPABASE_SERVICE_ROLE_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, jobs, send, name, on, schedule (+10 more)

### Community 16 - "masterdata.js"
Cohesion: 0.11
Nodes (27): collectDrugTypes(), collectFeedTypes(), deleteDrug(), deleteFeed(), deleteVaccine(), DRUG_TYPE_BASE, FEED_TYPE_BASE, firstNumber() (+19 more)

### Community 17 - "vetOfficeInfo"
Cohesion: 0.33
Nodes (12): deleteVetWorkEtcSaved(), onVetWorkEtcChange(), openVetOfficeInfoModal(), printVetWorkReport(), renderVetInvoiceSummary(), renderVetWorkEtc(), saveVetOfficeInfo(), saveVetWorkEtcCustom() (+4 more)

### Community 18 - "henShipment.js"
Cohesion: 0.14
Nodes (29): buildHenShipmentHtml(), deleteSelectedHenShipments(), editSelectedHenShipment(), HS_FIXED, hsAutoSeal(), hsEscAttr(), hsNextDocNo(), hsPad (+21 more)

### Community 19 - "renderVetSavedPanel"
Cohesion: 0.20
Nodes (18): buildVetInvoiceHtml(), buildVetTripHtml(), deleteVetSaved(), openVetSaved(), printVetInvoice(), printVetTrip(), renderVetPatrolSummary(), renderVetSavedPanel() (+10 more)

### Community 20 - "dashboard.js"
Cohesion: 0.21
Nodes (15): computeBreedStandardSummary(), computeEnvStandards(), computeFarmDayAges(), dashWeatherState, envLoadLabel(), FARM_DAY_AGE_SECTIONS, fetchDashboardWeather(), fetchPoultryPrices() (+7 more)

### Community 21 - "sms.js"
Cohesion: 0.19
Nodes (20): buildProgramSmsText(), extractFunctionErrorMessage(), fillSmsFromProgram(), invalidSmsNumbers(), openSmsModal(), parseSmsManualNumbers(), populateSmsProgramSelect(), renderSmsAutoLog() (+12 more)

### Community 22 - "renderVetDaily"
Cohesion: 0.31
Nodes (9): buildVetDailyHtml(), onVetDailyCarrierName(), renderVetDaily(), saveVetDailyCarrier(), toggleVetDailySelect(), toggleVetDailySelectAll(), vetDailyPermitNote(), vetIsPermitEntry() (+1 more)

### Community 23 - "supabaseClient.js"
Cohesion: 0.19
Nodes (11): deleteRow(), describeDbError(), editingId, insertRow(), refreshAllStores(), refreshOne(), sb, STORE (+3 more)

### Community 24 - "farms.js"
Cohesion: 0.17
Nodes (16): deleteFarm(), exportFarmsExcel(), FARM_SORT_DEFAULT, farmBreedNameFor(), farmHeadCount(), farmSelectedIds, farmSort, filteredFarms() (+8 more)

### Community 25 - "server.js"
Cohesion: 0.17
Nodes (16): handleKakaoImg(), handlePage(), http, PAGES_ALLOWED, pagesCache, sendJson(), server, byteLength() (+8 more)

### Community 26 - "schedule.js"
Cohesion: 0.33
Nodes (9): computeEvantTargets(), isCoccidiosisVaccine(), jumpToEvantSchedule(), jumpToFarmSchedule(), loadScheduleForFarm(), populateScheduleSelects(), renderEvantCard(), renderScheduleAlerts() (+1 more)

### Community 27 - "googleDrive.js"
Cohesion: 0.46
Nodes (7): backupPhotosToGoogleDrive(), ensureGDriveTokenClient(), gDriveFindOrCreateFolder(), gDriveFolderCache, gDriveUploadFile(), getGDriveAccessToken(), googleDriveEnabled()

### Community 28 - "vetParseLedger"
Cohesion: 0.17
Nodes (15): loadVetImportSheet(), onVetEntryFile(), renderVetImportPreview(), toggleVetImportAll(), toggleVetImportRow(), vetFarmForEntry(), vetFarmsByOwner(), vetImpAddDays() (+7 more)

### Community 29 - "saveVetPhotos"
Cohesion: 0.27
Nodes (11): moveVetPhoto(), onVetDailyBulkFiles(), onVetPhotoFiles(), openVetPhotoModal(), removeVetPhoto(), renderVetPhotoGrid(), saveVetPhotos(), vetBulkPlan() (+3 more)

### Community 30 - "pbPremium.js"
Cohesion: 0.38
Nodes (5): PBPM_CATEGORIES, PBPM_ITEMS, pbpmCategoryOf(), pbpmEsc(), renderPbPremiumPage()

### Community 32 - "auto-ship-sms/index.ts"
Cohesion: 0.18
Nodes (6): dayAge(), dayNum(), RULES, ALLOWED_ORIGINS, corsHeaders(), json()

### Community 34 - "rxProducts.js"
Cohesion: 0.60
Nodes (3): deleteRxProduct(), renderRxProducts(), saveRxProduct()

### Community 35 - "necropsyReport.js"
Cohesion: 0.10
Nodes (40): buildNcExcelFile(), buildNecropsyHtml(), deleteSelectedNecropsies(), editSelectedNecropsy(), kakaoSendSelectedNecropsies(), NC_ISSUER, ncEsc(), ncExcelRange() (+32 more)

### Community 39 - "vetEntriesForYm"
Cohesion: 0.16
Nodes (20): openVetDailyBulk(), printAllVetDaily(), printSelectedVetDaily(), printSelectedVetDiary(), printVetDaily(), printVetDiary(), printVetPatrol(), renderVetDiaryList() (+12 more)

### Community 40 - "vetCurrentPages"
Cohesion: 0.25
Nodes (9): buildVetDiaryHtml(), buildVetPatrolPageHtml(), buildVetWorkReportHtml(), vetCurrentPages(), vetDiaryBlueItems(), vetPatrolHalves(), vetPatrolPages(), vetSavedDiff() (+1 more)

### Community 41 - "drugStatements.js"
Cohesion: 0.08
Nodes (36): DST_BASE_KINDS, DST_DIGIT_PAIRS, DST_JONG, DST_STATUS_KO, dstAddItemRow(), dstAsciiUnits(), dstBalanceCache, dstBalanceOpen (+28 more)

### Community 42 - "dstEsc"
Cohesion: 0.40
Nodes (10): dstCheckRow(), dstCollectItems(), dstNum(), dstOnQtyUnit(), dstRowIsReturn(), dstSetRowSign(), dstStatedTotal(), dstSyncRowSign() (+2 more)

### Community 43 - "dstRunOcr"
Cohesion: 0.21
Nodes (23): dstAddPages(), dstAllOcrText(), dstApplyParsed(), dstCurPage(), dstMergedParsed(), dstOnReplacePhoto(), dstReadExtra(), dstReadPendingExtras() (+15 more)

### Community 44 - "renderDrugStatements"
Cohesion: 0.19
Nodes (25): deleteDrugStatement(), dstAmt(), dstBalanceGroups(), dstBalanceOf(), dstEsc(), dstFarmOf(), dstFmtQty(), dstIsReturn() (+17 more)

### Community 45 - "dstParseOcrText"
Cohesion: 0.18
Nodes (17): dstCombineParsed(), dstCorrectName(), dstDubious(), dstFillDatalists(), dstFixSpecs(), dstHistoryItems(), dstItemQuality(), dstJamo() (+9 more)

### Community 46 - "saveDrugStatement"
Cohesion: 0.28
Nodes (9): closeDstEdit(), dstNewPath(), dstOpenNext(), dstPageBlob(), dstPathBlob(), dstSignedUrl(), dstSkip(), dstSourceBlob() (+1 more)

### Community 47 - "dstParseBalance"
Cohesion: 0.83
Nodes (4): dstBalNum(), dstParseBalance(), dstParseBalanceByLayout(), dstParseBalanceDirect()

### Community 48 - "Supabase SQL 실행 규칙 (farm-pro)"
Cohesion: 0.40
Nodes (4): Supabase SQL 실행 규칙 (farm-pro), 같이 지킬 것, 묻지 않고 바로 실행 (치명적이지 않음), 반드시 먼저 사용자 확인 (치명적)

### Community 49 - "movePermitPhoto.js"
Cohesion: 0.13
Nodes (24): MP_PHOTO_NOT_NAME, MP_PHOTO_PASSES, MP_PLATE_REGIONS, MP_SIGUN, mpBulkSetMode(), mpDigitDist(), mpFixPlateMid(), mpFixWord() (+16 more)

### Community 50 - "paddleOcr.js"
Cohesion: 0.24
Nodes (15): PPOCR_MODELS, ppocrAssembleLines(), ppocrBoxesFromProb(), ppocrCharsFromMeta(), ppocrCtcDecode(), ppocrDetect(), ppocrFetchModel(), ppocrGetEngine() (+7 more)

### Community 51 - "sms-relay — 알리고 고정 IP 중계 서버"
Cohesion: 0.10
Nodes (19): 10. Supabase 시크릿 갱신, 11. 최종 테스트, 1. VM 생성, 2. 방화벽 열기 (80, 443), 3. Node.js 설치, 4. Caddy 설치 (자동 HTTPS), 5. server.js 올리기, 6. 환경변수 파일 (+11 more)

### Community 52 - "weather.js"
Cohesion: 0.12
Nodes (39): ANOM_MD_START, anomCompute(), anomDoy(), anomLoadClimatology(), anomLoadEnsemble(), anomMean(), anomPct(), anomRunBg() (+31 more)

### Community 53 - "syncLayerWeightNotes"
Cohesion: 0.23
Nodes (15): addProgramDayFromInput(), dayPlanHasContent(), ensureProgramDayRow(), generateDayRows(), onProgramBreedChange(), onProgramDurationChange(), onProgramSpeciesChange(), programDayRowHasInput() (+7 more)

### Community 54 - "renderPrograms"
Cohesion: 0.18
Nodes (16): buildFeedSection(), dayDrugPillsHtml(), deleteProgram(), filteredPrograms(), kakaoSendSelectedPrograms(), programAgeInfo(), programBreedName(), programEffectiveBreed() (+8 more)

### Community 55 - "buildProgramDayRow"
Cohesion: 0.38
Nodes (7): allowedVaccineSpecies(), buildProgramDayRow(), getVaccineOptions(), openDayPlanModal(), programDayDate(), programDayDateShort(), updateProgramDayDates()

### Community 56 - "programBatchHouseLabel"
Cohesion: 0.38
Nodes (7): collectFeedSlots(), existingProgramBatch(), populateFarmFilter(), programBatchHouseLabel(), saveProgram(), syncProgramBatch(), updateProgramBatchHint()

### Community 57 - "isInjectVaccine"
Cohesion: 0.29
Nodes (8): dayDrugLabel(), dayVaccineLabel(), dayVaccinePillHtml(), dayVaccinePrintHtml(), injectByParts(), isInjectVaccine(), paintVaccineInputs(), refDayCellHtml()

### Community 58 - "placementReport.js"
Cohesion: 0.08
Nodes (57): addPrScheduleRow(), buildPlacementReportHtml(), buildPlacementReportPages(), copySelectedPlacementReport(), deleteSelectedPlacementReports(), editSelectedPlacementReport(), kakaoSendSelectedPlacementReports(), onPrFarmChange() (+49 more)

### Community 59 - "updateDpNote"
Cohesion: 0.33
Nodes (7): layerWeightNoteText(), onDpDrugChange(), onDpVaccineChange(), paintDpVaccine(), programFormLayerWeightText(), removeDpDrugSlot(), updateDpNote()

### Community 60 - "updateDayNote"
Cohesion: 0.40
Nodes (6): onDrugSelectChange(), onVaccineSelectChange(), paintDayVaccine(), programDay1IsCocciVaccine(), removeDrugSlot(), updateDayNote()

### Community 61 - "dstReadImage"
Cohesion: 0.19
Nodes (16): dstBinarize(), dstDetectRotation(), dstDetectRotationPaddle(), dstDrawRotated(), dstEstimateSkew(), dstGetPaddle(), dstLineProfile(), dstLooksSideways() (+8 more)

### Community 62 - "signature.js"
Cohesion: 0.17
Nodes (17): sealCache, sealCachedUrl(), sealCells(), sealFontChars, sealLoadFont(), sealMakeDataUrl(), sealName(), sealPrepareFont() (+9 more)

### Community 63 - "vetPhotos.js"
Cohesion: 0.08
Nodes (60): autoLinkVetLibraryPhotos(), buildVetPhotoSheetHtml(), closeVphUpload(), deleteSelectedVetPhotos(), deleteVphFromEdit(), onVphUpFiles(), openVetPhotoUpload(), openVphEdit() (+52 more)

### Community 64 - "openProgramModal"
Cohesion: 0.24
Nodes (10): applyProgramAutoName(), applyProgramBreedDefault(), currentProgramFarmType(), duplicateProgram(), farmBreedDefault(), onProgramFarmChange(), openProgramModal(), populateFarmSelect() (+2 more)

### Community 65 - "print.js"
Cohesion: 0.23
Nodes (13): addPrintPageToPdf(), buildPrintPdf(), buildProgramPrintHtml(), downloadProgramPdf(), fitPrintHtmlToPages(), PDF_PAGE_MM, pdfDatedName(), pdfFromPrint() (+5 more)

## Knowledge Gaps
- **3 isolated node(s):** `RFC-2047`, `RFC-2231`, `RFC-822`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 310 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `kakaoSendSelectedPrograms()` connect `renderPrograms` to `programs.js`, `print.js`?**
  _High betweenness centrality (0.004) - this node is a cross-community bridge._
- **What connects `RFC-2047`, `RFC-2231`, `RFC-822` to the rest of the system?**
  _3 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `programs.js` be split into smaller, more focused modules?**
  _Cohesion score 0.11231884057971014 - nodes in this community are weakly interconnected._
- **Why does `buildProgramPrintHtml()` connect `print.js` to `renderPrograms`?**
  _High betweenness centrality (0.004) - this node is a cross-community bridge._
- **Should `drugSearch.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06696428571428571 - nodes in this community are weakly interconnected._
- **Why does `buildPrintPdf()` connect `print.js` to `movePermitBulk.js`?**
  _High betweenness centrality (0.003) - this node is a cross-community bridge._
- **Should `preShipment.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06641604010025062 - nodes in this community are weakly interconnected._