# 页面、业务与事件覆盖索引

由 node scripts/verify-route-matrix.mjs 生成。@ 后为 WXML 行号。只确认事件引用与源码符号，交互验证另见 TEST-REPORT.md。

14 个路由，7 个组件，288 处事件绑定。

|路径|检查范围|处理函数与行号|
|---|---|---|
|pages/home/home|家庭、统计、今日用药、临期、入口|onwechatlogin@12 · retryhousehold@15 · oncreatenameinput@27 · createhousehold@28 · onjoincodeinput@32 · joinhousehold@33 · goprofile@41,53,148 · dismisscarebanner@54 · gomedication@63,82,157,171 · retryurgent@95,185 · godetail@107,190 · loadmoreurgent@123,188 · goinventory@136,139,164,183,198 · closeAddSheet@205|
|pages/inventory/inventory|搜索、筛选、批次、低库存|onWechatLogin@11 · retryinventoryload@13 · gohome@14 · gofamily@18 · onSearchInput@33 · submitSearch@33 · clearSearch@34 · gobarcode@36 · selectCategory@41 · selectStatus@49 · toggleFilters@53 · clearInventoryFilters@59,68 · gocreate@67 · goDetail@72 · itemMenu@84 · keepFilterOpen@91 · closeFilters@91,93 · onDraftChange@95,96,97,98,99,100 · golocations@102 · resetDraft@104 · applyDraft@105 · closeAddSheet@109|
|pages/profile/profile|导出、成员、邀请、退出、主题、字号|oncaremodechange@14 · onthemodechange@33 · onwechatlogin@47 · retryprofile@53 · onnicknameinput@79 · savenickname@81 · copyinvitecode@83 · togglemembers@87 · retrymembers@96 · onmembermenu@103 · goallergy@104 · gohome@110 · gorecords@115 · gotrash@118 · chooseexport@127 · resharelast@130 · onleavehousehold@139 · onsignout@140 · closeAddSheet@144|
|pages/scan/scan|条码命中、未命中、取消、手动|onCameraScanCode@3 · onCameraError@3 · startScan@16 · toggleFlash@22 · openCodeInput@33 · openFoundItem@60,61 · goManual@64,72 · resetScan@65,71 · goBack@68 · closeCodeInput@79,84 · noop@80 · onManualCodeInput@82 · submitManualCode@82,85|
|pages/photo-recognize/photo-recognize|组件|onCameraError@4 · onChooseAlbum@30 · onShutterTap@40 · onFlipCamera@44|
|pages/item/item|编辑、照片、批次、位置、药品关联、流水、回收站|retryload@7,142,214,230 · startEdit@30 · chooseInventoryAction@36,37,38 · choosePhoto@48 · onEditName@53 · onEditCategory@57 · onEditUnit@66 · onEditBrand@71 · onEditSpec@75 · onEditLowStockThreshold@80 · onEditPaoDays@85 · cancelEdit@89 · saveEdit@90 · toggleAddBatch@98 · clearBatchAction@105 · saveNewBatch@113 · onEditBatchExpiry@120 · onEditBatchQuantity@127 · onEditBatchUnit@132 · cancelBatchEdit@135 · saveBatchEdit@136 · relocateActionBatch@160 · chooseActionBatch@163 · markOpened@167 · setBatchStatus@168,169 · onBatchTap@170,182 · togglehistory@177 · loadItemRecords@195 · goNewPlan@209 · goPlanEdit@217 · removeLink@241 · onLinkAllergenInput@244 · onLinkKindChange@245 · addLink@249 · deleteItem@255|
|pages/item-form/item-form|校验、拍照降级、原子录入、重试|onWechatLogin@4 · restore@9 · onRecognize@18 · onNameInput@32 · onCategoryChange@37 · onBrandInput@52,193 · onSpecInput@56,197 · retryLocations@71 · onToggleBatchExpand@78,88,93 · onRemoveBatch@82,94 · onBatchQuantityInput@103 · onBatchUnitInput@108 · onBatchDateMode@118,119,120 · onBatchExpiryChange@124 · onBatchProductionChange@137 · onBatchDaysInput@146 · onToggleBatchExtra@155 · onBatchLocationChange@160 · onAddBatch@171 · toggleMoreSettings@181 · onBarcodeInput@203 · onLowStockThresholdInput@207 · onPaoDaysInput@212 · checkSaveResult@220 · onSaveTap@221|
|pages/medication/medication|计划、确认、补记、漏服、历史|onWechatLogin@5 · gohome@8 · retryload@10,23,43,49,54,184,273 · goallergy@82,194,217,283 · confirmDose@91,225 · toggleTakenInCare@106 · correctDose@131,227 · toggleFamilyManage@139 · goNewPlan@151,240 · openPlanActions@162,176,251,265 · toggleHistory@164,253 · subscribeMedicationReminder@189,278 · goadherence@199,288 · closeAddSheet@297|
|pages/plan-form/plan-form|频次、时间、成员、幂等|onWechatLogin@5 · restore@15 · onMedicineChange@26 · onMemberChange@33 · checkSelection@40 · onFreqChange@53 · onStartChange@59 · onEndChange@65 · onTimeChange@74 · removeTime@77 · addTime@79 · onThresholdChange@87 · refreshReminderStatus@97 · onSubscribeReminder@106 · onSave@112|
|pages/adherence/adherence|周月统计、漏服明细|onwechatlogin@5 · retryload@13 · switchrange@22,23,24,25|
|pages/trash/trash|恢复、彻底删除确认|onWechatLogin@4 · retrytrash@7 · onrestoreitem@23 · onpurgeitem@24 · onrestorebatch@42 · onpurgebatch@43 · goInventory@49|
|pages/allergy/allergy|成员、分类、编辑、删除|onWechatLogin@5 · restore@18 · loadAllergens@30 · onCategoryFilter@34,35 · onEditInput@40 · cancelEdit@42 · saveEdit@43 · editAllergen@46 · classifyAllergen@47 · removeAllergen@51 · onCategoryChange@60 · onNewInput@68 · addAllergen@69|
|pages/locations/locations|增改删及被占用提示|onWechatLogin@4 · restore@9 · onNewInput@16 · addLocation@16,17 · openLocationInventory@30 · showLocationActions@32 · onRenameInput@35 · saveRename@35,38 · cancelRename@37|
|pages/records/records|时间筛选、动作、月度汇总|onwechatlogin@5 · retryrecords@12,52,61 · onrange@17 · onfilter@58|
|components/add-item-sheet/add-item-sheet|组件|onClose@1,12 · noop@1,2 · onManualTap@19 · onPhotoTap@30 · onScanTap@41|
|components/batch-form/batch-form|组件|onModeChange@3,4 · onExpiryChange@9 · onProductionChange@17 · onDaysInput@23 · onQuantityInput@35 · onUnitInput@39 · onLocationChange@44|
|components/entry-field/entry-field|组件|oninput@3 · onselect@5|
|components/login-panel/login-panel|组件|onEmailInput@11 · onCodeInput@20 · submit@21,29 · sendCode@25|
|components/state-view/state-view|组件|onAction@6|
|components/wechat-login-panel/wechat-login-panel|组件|login@6 · openPrivacy@8|
|custom-tab-bar/index|组件|scanmenu@6 · switchpage@13|
