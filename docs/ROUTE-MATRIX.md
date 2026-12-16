# 页面、业务与事件覆盖索引

由 node scripts/verify-route-matrix.mjs 生成。@ 后为 WXML 行号。只确认事件引用与源码符号，交互验证另见 TEST-REPORT.md。

13 个路由，6 个组件，213 处事件绑定。

|路径|检查范围|处理函数与行号|
|---|---|---|
|pages/home/home|家庭、统计、今日用药、临期、入口|onwechatlogin@12 · retryhousehold@15 · oncreatenameinput@27 · createhousehold@28 · onjoincodeinput@32 · joinhousehold@33 · goprofile@40 · gomedication@49,63 · goinventory@56,75,90 · retryurgent@77 · loadmoreurgent@80 · godetail@82|
|pages/inventory/inventory|搜索、筛选、批次、低库存|onWechatLogin@11 · retryinventoryload@13 · gohome@14 · gofamily@18 · onSearchInput@33 · submitSearch@33 · clearSearch@34 · gobarcode@36 · selectCategory@41 · selectStatus@49 · toggleFilters@53 · clearInventoryFilters@58,67 · gocreate@66 · goDetail@71 · itemMenu@83 · keepFilterOpen@90 · closeFilters@90,92 · onDraftChange@94,95,96,97,98,99 · golocations@101 · resetDraft@103 · applyDraft@104|
|pages/profile/profile|导出、成员、邀请、退出、主题、字号|onlargetextchange@7 · onthemodechange@20 · onwechatlogin@34 · retryprofile@40 · onnicknameinput@59 · savenickname@61 · copyinvitecode@63 · togglemembers@67 · retrymembers@76 · onmembermenu@83 · goallergy@84 · gohome@90 · gorecords@95 · gotrash@98 · chooseexport@108 · resharelast@111 · onleavehousehold@120 · onsignout@121|
|pages/scan/scan|条码命中、未命中、取消、手动|startScan@18 · goManual@19 · openFoundItem@20,21 · goBack@22|
|pages/item/item|编辑、照片、批次、位置、药品关联、流水、回收站|retryload@4,136,208,224 · startEdit@24 · chooseInventoryAction@30,31,32 · choosePhoto@42 · onEditName@47 · onEditCategory@51 · onEditUnit@60 · onEditBrand@65 · onEditSpec@69 · onEditLowStockThreshold@74 · onEditPaoDays@79 · cancelEdit@83 · saveEdit@84 · toggleAddBatch@92 · clearBatchAction@99 · saveNewBatch@107 · onEditBatchExpiry@114 · onEditBatchQuantity@121 · onEditBatchUnit@126 · cancelBatchEdit@129 · saveBatchEdit@130 · relocateActionBatch@154 · chooseActionBatch@157 · markOpened@161 · setBatchStatus@162,163 · onBatchTap@164,176 · togglehistory@171 · loadItemRecords@189 · goNewPlan@203 · goPlanEdit@211 · removeLink@235 · onLinkAllergenInput@238 · onLinkKindChange@239 · addLink@243 · deleteItem@249|
|pages/item-form/item-form|校验、拍照降级、原子录入、重试|onWechatLogin@4 · restore@9 · onRecognize@18 · onNameInput@29 · onCategoryChange@33 · onUnitInput@42 · onBrandInput@47 · onSpecInput@51 · onBarcodeInput@56 · onLowStockThresholdInput@60 · onPaoDaysInput@65 · retryLocations@74 · checkSaveResult@84 · onSaveTap@85|
|pages/medication/medication|计划、确认、补记、漏服、历史|onWechatLogin@5 · gohome@8 · retryload@10,23,42 · confirmDose@59 · correctDose@61 · goNewPlan@74 · openPlanActions@85,99 · toggleHistory@87 · subscribeMedicationReminder@107 · goallergy@112 · goadherence@117|
|pages/plan-form/plan-form|频次、时间、成员、幂等|onWechatLogin@5 · restore@12 · onMedicineChange@22 · onMemberChange@29 · checkSelection@36 · onFreqChange@48 · onStartChange@54 · onEndChange@60 · onTimeChange@69 · removeTime@72 · addTime@74 · onThresholdChange@82 · onSubscribeReminder@95 · onSave@101|
|pages/adherence/adherence|周月统计、漏服明细|onwechatlogin@5 · retryload@13 · switchrange@22,23,24,25|
|pages/trash/trash|恢复、彻底删除确认|onWechatLogin@4 · retrytrash@7 · onrestoreitem@22 · onpurgeitem@23 · onrestorebatch@41 · onpurgebatch@42 · goInventory@48|
|pages/allergy/allergy|成员、分类、编辑、删除|onWechatLogin@5 · restore@13 · loadAllergens@24 · onCategoryFilter@28,29 · onEditInput@34 · cancelEdit@36 · saveEdit@37 · editAllergen@40 · classifyAllergen@41 · removeAllergen@45 · onCategoryChange@54 · onNewInput@62 · addAllergen@63|
|pages/locations/locations|增改删及被占用提示|onWechatLogin@4 · restore@9 · onNewInput@16 · addLocation@16,17 · showLocationActions@32 · onRenameInput@35 · saveRename@35,38 · cancelRename@37|
|pages/records/records|时间筛选、动作、月度汇总|onwechatlogin@5 · retryrecords@9,48,57 · onrange@13 · onfilter@54|
|components/batch-form/batch-form|组件|onModeChange@3,4 · onExpiryChange@9 · onProductionChange@17 · onDaysInput@23 · onQuantityInput@35 · onUnitInput@39 · onLocationChange@44|
|components/entry-field/entry-field|组件|oninput@3 · onselect@5|
|components/login-panel/login-panel|组件|onEmailInput@11 · onCodeInput@20 · submit@21,29 · sendCode@25|
|components/state-view/state-view|组件|onAction@6|
|components/wechat-login-panel/wechat-login-panel|组件|login@8 · openPrivacy@10|
|custom-tab-bar/index|组件|scanmenu@6 · switchpage@13|
