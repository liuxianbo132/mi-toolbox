# 页面、业务与事件覆盖索引

由 node scripts/verify-route-matrix.mjs 生成。@ 后为 WXML 行号。只确认事件引用与源码符号，交互验证另见 TEST-REPORT.md。

14 个路由，7 个组件，287 处事件绑定。

|路径|检查范围|处理函数与行号|
|---|---|---|
|pages/home/home|家庭、统计、今日用药、临期、入口|onwechatlogin@12 · retryhousehold@15 · oncreatenameinput@27 · createhousehold@28 · onjoincodeinput@32 · joinhousehold@33 · goprofile@41,53,148 · dismisscarebanner@54 · gomedication@63,82,157,171 · retryurgent@95,185 · godetail@107,190 · loadmoreurgent@123,188 · goinventory@136,139,164,183,198 · closeAddSheet@205|
|pages/inventory/inventory|搜索、筛选、批次、低库存|onWechatLogin@11 · retryinventoryload@13 · gohome@14 · gofamily@18 · onSearchInput@33 · submitSearch@33 · clearSearch@34 · gobarcode@36 · selectCategory@41 · selectStatus@49 · toggleFilters@53 · clearInventoryFilters@58,67 · gocreate@66 · goDetail@71 · itemMenu@83 · keepFilterOpen@90 · closeFilters@90,92 · onDraftChange@94,95,96,97,98,99 · golocations@101 · resetDraft@103 · applyDraft@104 · closeAddSheet@108|
|pages/profile/profile|导出、成员、邀请、退出、主题、字号|oncaremodechange@14 · onthemodechange@33 · onwechatlogin@47 · retryprofile@53 · onnicknameinput@72 · savenickname@74 · copyinvitecode@76 · togglemembers@80 · retrymembers@89 · onmembermenu@96 · goallergy@97 · gohome@103 · gorecords@108 · gotrash@111 · chooseexport@121 · resharelast@124 · onleavehousehold@133 · onsignout@134 · closeAddSheet@138|
|pages/scan/scan|条码命中、未命中、取消、手动|onCameraScanCode@3 · onCameraError@3 · startScan@16 · toggleFlash@22 · openCodeInput@33 · openFoundItem@60,61 · goManual@64,72 · resetScan@65,71 · goBack@68 · closeCodeInput@79,84 · noop@80 · onManualCodeInput@82 · submitManualCode@82,85|
|pages/photo-recognize/photo-recognize|组件|onCameraError@4 · onChooseAlbum@30 · onShutterTap@40 · onFlipCamera@44|
|pages/item/item|编辑、照片、批次、位置、药品关联、流水、回收站|retryload@4,136,208,224 · startEdit@24 · chooseInventoryAction@30,31,32 · choosePhoto@42 · onEditName@47 · onEditCategory@51 · onEditUnit@60 · onEditBrand@65 · onEditSpec@69 · onEditLowStockThreshold@74 · onEditPaoDays@79 · cancelEdit@83 · saveEdit@84 · toggleAddBatch@92 · clearBatchAction@99 · saveNewBatch@107 · onEditBatchExpiry@114 · onEditBatchQuantity@121 · onEditBatchUnit@126 · cancelBatchEdit@129 · saveBatchEdit@130 · relocateActionBatch@154 · chooseActionBatch@157 · markOpened@161 · setBatchStatus@162,163 · onBatchTap@164,176 · togglehistory@171 · loadItemRecords@189 · goNewPlan@203 · goPlanEdit@211 · removeLink@235 · onLinkAllergenInput@238 · onLinkKindChange@239 · addLink@243 · deleteItem@249|
|pages/item-form/item-form|校验、拍照降级、原子录入、重试|onWechatLogin@4 · restore@9 · onRecognize@18 · onNameInput@32 · onCategoryChange@37 · onBrandInput@52,193 · onSpecInput@56,197 · retryLocations@71 · onToggleBatchExpand@78,88,93 · onRemoveBatch@82,94 · onBatchQuantityInput@103 · onBatchUnitInput@108 · onBatchDateMode@118,119,120 · onBatchExpiryChange@124 · onBatchProductionChange@137 · onBatchDaysInput@146 · onToggleBatchExtra@155 · onBatchLocationChange@160 · onAddBatch@171 · toggleMoreSettings@181 · onBarcodeInput@203 · onLowStockThresholdInput@207 · onPaoDaysInput@212 · checkSaveResult@220 · onSaveTap@221|
|pages/medication/medication|计划、确认、补记、漏服、历史|onWechatLogin@5 · gohome@8 · retryload@10,23,43,49,54,184,273 · goallergy@82,194,217,283 · confirmDose@91,225 · toggleTakenInCare@106 · correctDose@131,227 · toggleFamilyManage@139 · goNewPlan@151,240 · openPlanActions@162,176,251,265 · toggleHistory@164,253 · subscribeMedicationReminder@189,278 · goadherence@199,288 · closeAddSheet@297|
|pages/plan-form/plan-form|频次、时间、成员、幂等|onWechatLogin@5 · restore@12 · onMedicineChange@22 · onMemberChange@29 · checkSelection@36 · onFreqChange@49 · onStartChange@55 · onEndChange@61 · onTimeChange@70 · removeTime@73 · addTime@75 · onThresholdChange@83 · refreshReminderStatus@93 · onSubscribeReminder@102 · onSave@108|
|pages/adherence/adherence|周月统计、漏服明细|onwechatlogin@5 · retryload@13 · switchrange@22,23,24,25|
|pages/trash/trash|恢复、彻底删除确认|onWechatLogin@4 · retrytrash@7 · onrestoreitem@23 · onpurgeitem@24 · onrestorebatch@42 · onpurgebatch@43 · goInventory@49|
|pages/allergy/allergy|成员、分类、编辑、删除|onWechatLogin@5 · restore@13 · loadAllergens@24 · onCategoryFilter@28,29 · onEditInput@34 · cancelEdit@36 · saveEdit@37 · editAllergen@40 · classifyAllergen@41 · removeAllergen@45 · onCategoryChange@54 · onNewInput@62 · addAllergen@63|
|pages/locations/locations|增改删及被占用提示|onWechatLogin@4 · restore@9 · onNewInput@16 · addLocation@16,17 · showLocationActions@32 · onRenameInput@35 · saveRename@35,38 · cancelRename@37|
|pages/records/records|时间筛选、动作、月度汇总|onwechatlogin@5 · retryrecords@9,48,57 · onrange@13 · onfilter@54|
|components/add-item-sheet/add-item-sheet|组件|onClose@1,12 · noop@1,2 · onManualTap@19 · onPhotoTap@30 · onScanTap@41|
|components/batch-form/batch-form|组件|onModeChange@3,4 · onExpiryChange@9 · onProductionChange@17 · onDaysInput@23 · onQuantityInput@35 · onUnitInput@39 · onLocationChange@44|
|components/entry-field/entry-field|组件|oninput@3 · onselect@5|
|components/login-panel/login-panel|组件|onEmailInput@11 · onCodeInput@20 · submit@21,29 · sendCode@25|
|components/state-view/state-view|组件|onAction@6|
|components/wechat-login-panel/wechat-login-panel|组件|login@6 · openPrivacy@8|
|custom-tab-bar/index|组件|scanmenu@6 · switchpage@13|
