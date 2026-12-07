# Graph Report - farm-pro  (2026-12-07)

## Corpus Check
- 41 files · ~103,135 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .ico 1, .webmanifest 1)

## Summary
- 843 nodes · 1575 edges · 43 communities (38 shown, 5 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `9bc4f78c`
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
- vetDefaultYm
- supabaseClient.js
- farms.js
- server.js
- schedule.js
- googleDrive.js
- vetParseLedger
- saveVetPhotos
- pbPremium.js
- index.ts
- rxProducts.js
- necropsyReport.js
- reports.js
- buildVetInvoiceHtml
- renderVetEntries
- onVetDailyBulkFiles
- print.js

## God Nodes (most connected - your core abstractions)
1. `renderPrograms()` - 15 edges
2. `vetDefaultYm()` - 15 edges
3. `kakaoSendFarms()` - 12 edges
4. `vetEntriesForYm()` - 12 edges
5. `renderDrugSearchPanel()` - 11 edges
6. `kakaoSendPrintPages()` - 11 edges
7. `sendKakao()` - 11 edges
8. `vetOfficeInfo()` - 11 edges
9. `process_telegram_commands()` - 11 edges
10. `viewProgram()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `kakaoSendSelectedPrograms()` --indirect_call--> `buildProgramPrintHtml()`  [INFERRED]
  js/programs.js → js/print.js

## Import Cycles
- None detected.

## Communities (43 total, 5 thin omitted)

### Community 0 - "programs.js"
Cohesion: 0.06
Nodes (70): addDpDrugSlot(), addDrugSlot(), addFeedSlot(), allowedVaccineSpecies(), applyProgramAutoName(), applyProgramBreedDefault(), buildFeedSection(), collectDpDrugs() (+62 more)

### Community 1 - "drugSearch.js"
Cohesion: 0.07
Nodes (62): attachDrugDetails(), bindDsearch(), CHOSEONG, choseongMatchIndex(), dropExportOnly(), DRUG_FORM_WHITELIST, DRUG_SPECIES, DRUG_SYMPTOM_ALIAS (+54 more)

### Community 2 - "preShipment.js"
Cohesion: 0.07
Nodes (47): addPsRow(), buildPreShipmentHtml(), buildPsExcelFile(), buildPsFeeSheet(), collectPsRows(), deleteSelectedPreShipments(), editSelectedPreShipment(), kakaoSendSelectedPreShipments() (+39 more)

### Community 3 - "movePermit.js"
Cohesion: 0.10
Nodes (39): buildMovePermitHtml(), collectMpSigns(), deleteSelectedMovePermits(), duplicateMovePermit(), duplicateSelectedMovePermit(), editSelectedMovePermit(), MP_CLINICAL_SIGNS, MP_FORM_TYPES (+31 more)

### Community 4 - "movePermitBulk.js"
Cohesion: 0.09
Nodes (38): RFC-2047, RFC-2231, RFC-822, buildMovePermitsPdf(), buildMpMime(), downloadSelectedMovePermitsPdf(), getGmailAccessToken(), issueMpBulk() (+30 more)

### Community 5 - "vetReport.js"
Cohesion: 0.07
Nodes (33): buildVetDiaryHtml(), editSelectedVetEntry(), onVetContentSelChange(), onVetEntryFarmChange(), openVetEntryModal(), populateVetEntryFarms(), printSelectedVetDiary(), renderVetImportPreview() (+25 more)

### Community 6 - "medicationLog.js"
Cohesion: 0.13
Nodes (30): dayAgeOnDate(), deleteMedicationLog(), deleteViewedConsultLog(), editViewedConsultLog(), fillMlDoseFromDrug(), isConsultLog(), loadConsultViewPhotos(), loadMlExistingPhotoUrls() (+22 more)

### Community 7 - "prescriptions.js"
Cohesion: 0.11
Nodes (33): addRxItemSlot(), buildPrescriptionHtml(), collectRxItems(), deleteRxPrescription(), deleteSelectedRxPrescriptions(), editSelectedRxPrescription(), initRxItemSlots(), onRxFarmChange() (+25 more)

### Community 8 - "send_daily_age.py"
Cohesion: 0.12
Nodes (14): add_exclusion(), candidate_line(), day_age(), extract_name_and_age(), fetch_exclusions(), fetch_programs(), find_candidates(), get_telegram_updates() (+6 more)

### Community 9 - "clinicalAssessment.js"
Cohesion: 0.13
Nodes (28): caBatchLabel(), caDraft, CLINICAL_ITEMS, CLINICAL_MAX, dayAgeOn(), deleteClinicalAssessment(), GRADE_BANDS, gradeBadgeClass() (+20 more)

### Community 10 - "kakao.js"
Cohesion: 0.15
Nodes (33): closeKakaoReady(), fillKakaoFromProgram(), kakaoCanShareFiles(), kakaoCardTitle(), kakaoCopyReadyImage(), kakaoCoverTitleLines(), kakaoErrorMessage(), kakaoFarmLines() (+25 more)

### Community 11 - "app.js"
Cohesion: 0.14
Nodes (15): boot(), COLLAPSIBLE_SECTIONS, DEFAULT_OPEN_SECTIONS, initSidebarSections(), loadClosedSections(), loadOpenSections(), manualRefresh(), PAGE_ACTIONS (+7 more)

### Community 12 - "rodentControl.js"
Cohesion: 0.16
Nodes (21): deleteRodentAssessment(), openRodentModal(), populateRodentFarmFilter(), printRodentReport(), rcDraft, renderRodentAssessments(), renderRodentInputs(), RODENT_ACTION_MATRIX (+13 more)

### Community 13 - "batches.js"
Cohesion: 0.18
Nodes (16): buildBatchEnvHtml(), computeBatchDisplayStatus(), computeDayAge(), deleteBatch(), deleteSelectedBatch(), editSelectedBatch(), onBatchFarmChange(), onBatchSpeciesChange() (+8 more)

### Community 14 - "breedStandards.js"
Cohesion: 0.10
Nodes (16): ARBORACRES_DATA, BROILER_ENV_BY_BREED, BROILER_ENV_DEFAULT, COBB500_DATA, CONSULT_BREEDS, ENV_SOURCE, HYLINE_BROWN_DATA, HYLINE_W36_DATA (+8 more)

### Community 15 - "steps"
Cohesion: 0.11
Nodes (18): SUPABASE_SERVICE_ROLE_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, jobs, send, name, on, schedule (+10 more)

### Community 16 - "masterdata.js"
Cohesion: 0.16
Nodes (14): collectDrugTypes(), deleteDrug(), deleteFeed(), deleteVaccine(), DRUG_TYPE_BASE, openDrugModal(), populateDrugTypeFilter(), populateDrugTypeSelect() (+6 more)

### Community 17 - "vetOfficeInfo"
Cohesion: 0.33
Nodes (11): buildVetWorkReportHtml(), deleteVetWorkEtcSaved(), onVetWorkEtcChange(), openVetOfficeInfoModal(), printVetWorkReport(), renderVetWorkEtc(), saveVetOfficeInfo(), saveVetWorkEtcOptions() (+3 more)

### Community 18 - "henShipment.js"
Cohesion: 0.20
Nodes (17): buildHenShipmentHtml(), deleteSelectedHenShipments(), editSelectedHenShipment(), HS_FIXED, hsNextDocNo(), hsSelectedIds, kakaoSendSelectedHenShipments(), onHsAppliedAtChange() (+9 more)

### Community 19 - "renderVetSavedPanel"
Cohesion: 0.32
Nodes (13): buildVetTripHtml(), deleteVetSaved(), printVetTrip(), renderVetInvoiceSummary(), renderVetPatrolSummary(), renderVetSavedPanel(), renderVetTripSummary(), renderVetWorkReportSummary() (+5 more)

### Community 20 - "dashboard.js"
Cohesion: 0.21
Nodes (15): computeBreedStandardSummary(), computeEnvStandards(), computeFarmDayAges(), dashWeatherState, envLoadLabel(), FARM_DAY_AGE_SECTIONS, fetchDashboardWeather(), fetchPoultryPrices() (+7 more)

### Community 21 - "sms.js"
Cohesion: 0.28
Nodes (14): buildProgramSmsText(), extractFunctionErrorMessage(), fillSmsFromProgram(), invalidSmsNumbers(), openSmsModal(), parseSmsManualNumbers(), populateSmsProgramSelect(), renderSmsFarmList() (+6 more)

### Community 22 - "vetDefaultYm"
Cohesion: 0.19
Nodes (15): buildVetDailyHtml(), buildVetPatrolPageHtml(), printAllVetDaily(), printSelectedVetDaily(), printVetDaily(), printVetPatrol(), renderVetDaily(), renderVetDiaryList() (+7 more)

### Community 23 - "supabaseClient.js"
Cohesion: 0.21
Nodes (10): deleteRow(), describeDbError(), editingId, insertRow(), refreshAllStores(), refreshOne(), sb, STORE (+2 more)

### Community 24 - "farms.js"
Cohesion: 0.17
Nodes (16): deleteFarm(), exportFarmsExcel(), FARM_SORT_DEFAULT, farmBreedNameFor(), farmHeadCount(), farmSelectedIds, farmSort, filteredFarms() (+8 more)

### Community 25 - "server.js"
Cohesion: 0.31
Nodes (9): byteLength(), handleFetchCustoms(), handleFetchKrei(), handleFetchMafra(), handleSendSms(), http, readBody(), sendJson() (+1 more)

### Community 26 - "schedule.js"
Cohesion: 0.38
Nodes (9): computeEvantTargets(), isCoccidiosisVaccine(), jumpToEvantSchedule(), jumpToFarmSchedule(), loadScheduleForFarm(), populateScheduleSelects(), renderEvantCard(), renderScheduleAlerts() (+1 more)

### Community 27 - "googleDrive.js"
Cohesion: 0.46
Nodes (7): backupPhotosToGoogleDrive(), ensureGDriveTokenClient(), gDriveFindOrCreateFolder(), gDriveFolderCache, gDriveUploadFile(), getGDriveAccessToken(), googleDriveEnabled()

### Community 28 - "vetParseLedger"
Cohesion: 0.36
Nodes (8): loadVetImportSheet(), onVetEntryFile(), vetImpAddDays(), vetImpHeader(), vetImpNorm(), vetImpPeriodStart(), vetParseLedger(), vetXlDate()

### Community 29 - "saveVetPhotos"
Cohesion: 0.36
Nodes (9): moveVetPhoto(), onVetPhotoFiles(), openVetPhotoModal(), openVetSaved(), removeVetPhoto(), renderVetPhotoGrid(), saveVetPhotos(), vetPhotoEntry() (+1 more)

### Community 30 - "pbPremium.js"
Cohesion: 0.38
Nodes (5): PBPM_CATEGORIES, PBPM_ITEMS, pbpmCategoryOf(), pbpmEsc(), renderPbPremiumPage()

### Community 32 - "index.ts"
Cohesion: 0.40
Nodes (3): ALLOWED_ORIGINS, corsHeaders(), json()

### Community 34 - "rxProducts.js"
Cohesion: 0.60
Nodes (3): deleteRxProduct(), renderRxProducts(), saveRxProduct()

### Community 35 - "necropsyReport.js"
Cohesion: 0.13
Nodes (32): buildNcExcelFile(), buildNecropsyHtml(), deleteSelectedNecropsies(), editSelectedNecropsy(), kakaoSendSelectedNecropsies(), NC_ISSUER, ncEsc(), ncExcelRange() (+24 more)

### Community 39 - "buildVetInvoiceHtml"
Cohesion: 0.50
Nodes (4): buildVetInvoiceHtml(), printVetInvoice(), vetMonthEndLabel(), viResidentNo()

### Community 40 - "renderVetEntries"
Cohesion: 0.29
Nodes (7): deleteSelectedVetEntries(), renderVetEntries(), saveVetEntry(), saveVetImport(), toggleVetEntrySelect(), toggleVetEntrySelectAll(), vetEntryContentValue()

### Community 41 - "onVetDailyBulkFiles"
Cohesion: 0.33
Nodes (6): onVetDailyBulkFiles(), openVetDailyBulk(), vetBulkPlan(), vetDailyBulkTargets(), vetResizeImage(), vetShuffle()

### Community 42 - "print.js"
Cohesion: 0.83
Nodes (3): buildProgramPrintHtml(), fitPrintHtmlToOnePage(), printProgram()

## Knowledge Gaps
- **3 isolated node(s):** `RFC-2047`, `RFC-2231`, `RFC-822`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 198 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `kakaoSendSelectedPrograms()` connect `programs.js` to `print.js`?**
  _High betweenness centrality (0.001) - this node is a cross-community bridge._
- **What connects `RFC-2047`, `RFC-2231`, `RFC-822` to the rest of the system?**
  _3 weakly-connected nodes found - possible missing edges._
- **Should `programs.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06012176560121765 - nodes in this community are weakly interconnected._
- **Why does `buildProgramPrintHtml()` connect `print.js` to `programs.js`?**
  _High betweenness centrality (0.001) - this node is a cross-community bridge._
- **Should `drugSearch.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06696428571428571 - nodes in this community are weakly interconnected._
- **Should `preShipment.js` be split into smaller, more focused modules?**
  _Cohesion score 0.07372549019607844 - nodes in this community are weakly interconnected._
- **Should `movePermit.js` be split into smaller, more focused modules?**
  _Cohesion score 0.10256410256410256 - nodes in this community are weakly interconnected._