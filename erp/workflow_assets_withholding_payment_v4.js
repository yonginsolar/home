/* Optional code only. This loader never caches users, permissions or business data. */
(function (root) {
    'use strict';
    const local = path => new URL(path, document.baseURI).href;
    const assets = Object.freeze({
        spreadsheet: {src:local('../shared/vendor/xlsx-0.20.3.full.min.js'), integrity:'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT', ready:() => root.XLSX?.version === '0.20.3'},
        chart: {src:'https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js', integrity:'sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe+6DChMTBJemed7ZnvJ', ready:() => root.Chart?.version === '4.5.1'},
        calendar: {src:'https://cdn.jsdelivr.net/npm/fullcalendar@6.1.8/index.global.min.js', integrity:'sha384-n4VL2mHw6ER8HxL4KH/pGa4ZTDkXrXtr5VHKdtXrgvrbP5MrydzsAFLP5kV9h9VY', ready:() => root.FullCalendar?.version === '6.1.8' && typeof root.FullCalendar.Calendar === 'function'},
        calendarKo: {src:local('../shared/vendor/fullcalendar-ko-6.1.8.global.min.js'), integrity:'sha384-2367S6fxrA/O37Pse+mIme1QAUoP5+KWqeuFgdlG/JElDema4XKWWQTQRb0ZGi2Q', ready:() => root.FullCalendar?.globalLocales?.some(locale => locale.code === 'ko') === true},
        meetingNotice: {src:local('approval_meeting_notice_v1_2_0.js?v=1.2.0'), integrity:'sha384-+wZbl6JxXfPY0/HjrHtMWEk+4X3p/kZ8L5YR/pUCQt6FehFJIoSUbAXFZyXgfRAW', ready:() => root.CoopMeetingNotice?.version === '1.2.0'},
        approvalPrint: {src:local('approval_print_templates.js?v=1.1.0'), integrity:'sha384-0xAd/FTQcKzkMv/Yttqr3tvwL40wfrPUmmr3x7WIfNOfNDNx8hY2YxWrUoktoizI', ready:() => root.ApprovalPrintTemplates?.version === '1.1.0'},
        approvalPrintAttachments: {src:local('approval_print_attachments.js?v=1.0.0'), integrity:'sha384-SfC3sFiucH/VFTbvTn/FMXQpncg/G8PxLHQyP+3ORDNcfWugR11ueVaoIzPoaABe', ready:() => root.ApprovalPrintAttachments?.version === '1.0.0'},
        pdfCreate: {src:local('assets/vendor/pdf-lib-1.17.1.min.js'), integrity:'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI', ready:() => typeof root.PDFLib?.PDFDocument?.create === 'function'},
        serviceTax: {src:'/shared/service_income_tax_v1.js?v=cf-070c6aa4d9e876d223fa8395d5b8b6e4', integrity:'sha384-TJAnblyjbPQnrr/HxbTDX9hvuR3ZHMMkh37Yc21P6AXyDV+74wlqonkKu+81qLR8', ready:()=>!!root.ServiceIncomeTax},
        accountingGuide: {src:local('accounting_guide_v1_4_19.js?v=cf-fdebc5bd54dce7746636f81370950c1e'), integrity:'sha384-pIJNvl+a95G/Qrxx+sz5NIlJr2ZLOOBgPmQqRejK9yX3vOcbgEgvNYVcqX7QZ71B', ready:() => root.CoopAccountingGuide?.version === '1.4.19'},
        accountingGuideStyle: {src:local('accounting_guide_v1_4_13.css'), integrity:'sha384-nquHzyL/GnF9fkYSLFouMKlSftAKyvcn0hNjelYgGn4wMugWkHIOuUN3Tg2pJLpb', style:true},
        accountingWithholdingPaymentGuide: {src:local('accounting_withholding_payment_guide_v1.js'), integrity:'sha384-JhU70Gp/xE5+PUuL5+PSiKkvHymw7QCAGC5Snvc4QqVYodf8dz2ybBqdHsb5x7Lq', ready:() => root.AccountingWithholdingPaymentGuide?.version === '1.0.0'},
        vatCardContent: {src:local('accounting_vat_card_content_v1.js'), integrity:'sha384-XErhQPyK0ndCtSh4/LKgCec0+vE+5IlmjSKRi7zVaURSl54ITagMERxgmbfNP6vn', ready:() => root.CoopVatCardContent?.version === '1.0.0'},
        smartaGuide: {src:local('accounting_smarta_guide.js?v=cf-6d85a3cf92f1d2ae24382feca48d9115'), integrity:'sha384-T0bI8LVspgWiOzExNgM4UbLgGI7d7YF6k5TdBIDFbYATAUJOjmWnV7pA5/yMRA8W', ready:() => root.CoopSmartaGuide?.version === '1.5.1'},
        financialEngine: {src:local('financial_statements_engine.js?v=1.1.0'),integrity:'sha384-tHgs9MvyMyqTqO0xgb085190rccIQa+mRTNiZDpLTrpvvs5qMnZ+MZhqgVRV9H/s',ready:()=>root.FinancialStatementsEngine?.version==='1.1.0'},
        contractPdf: {src:local('assets/vendor/html2pdf-0.10.1.bundle.min.js'),integrity:'sha384-Yv5O+t3uE3hunW8uyrbpPW3iw6/5/Y7HitWJBLgqfMoA36NogMmy+8wWZMpn3HWc',ready:()=>typeof root.html2pdf==='function'},
        printService: {src:local('print_service.js?v=20261122-demand-1'),integrity:'sha384-TmgvwUSxyIOMFJuA1hIKRjbuwdFpUvxm9qBpgTiITofaXJbuYIr0McNowAYr5I1r',ready:()=>typeof PrintService!=='undefined'&&typeof PrintService.printSalary==='function'},
        employeeCertificatePrint: {src:local('employee_certificate_print.js?v=20261119-1'),integrity:'sha384-MaXwoJKzC1mpKc5YfdSfTyBHNkDE9M4sQhxPdzxuNhlR5c5W2+wuzbKMNa6luSG9',ready:()=>typeof root.EmployeeCertificatePrint?.open==='function'},
        expoEmployeeCertificate: {src:local('expo_employee_certificate.js?v=20261022-1'),integrity:'sha384-UG6VUY2x7hY7XhAT26fBsNqkbe3VMvaXf3YRfvE0BRSSrs4ZNIibnAL5rG/4XjoX',ready:()=>typeof root.ExpoEmployeeCertificate?.prepare==='function'},
        mypageInsurance: {src:local('hr_insurance_status.js?v=1.0.1'),integrity:'sha384-XKzKplCd2A5/vUMMvshHOV9fYiZXP+yh62pBeql/jHOxIePyQMKgfkM4RrmMmKwz',ready:()=>typeof root.HrInsuranceStatus?.mount==='function'},
        aiMemberDetails: {src:local('ai_member_details_settings.js?v=1.0.0'),integrity:'sha384-ricDiFfEvns5x0CJ9RTxl3k1W3zgLFETEfJV2if+iSKFYLs4aTZLFd8u9YoG6ziU',ready:()=>typeof root.ErpAiMemberDetailsSettings?.open==='function'},
        mypageAi: {src:local('ai_connection.js?v=1.3.3'),integrity:'sha384-wfWlSZjPbLjleXTW7NLvAe0z1mGOLRyfJ0KOq4ImhEFlvXSdyJJxhd76ReDhc+1y',ready:()=>typeof root.ErpAiConnections?.mount==='function'},
        financialStatements: {src:local('financial_statements_v1_1_8.js?v=cf-32d2b7d831504dabfc7b358b98eef02b'),integrity:'sha384-pobkejwqARrRXzYvz0BfHJox3MPOyB+fEDT1Wj7DfeX+xJj4wlBhCBY6b6Xr76m+',ready:()=>root.FinancialStatements?.version==='1.1.7'},
        accountingTax: {src:local('accounting_tax_tasks_v1_2_4.js?v=cf-27e982f6ff587fbaa2e290bb85c9e124'),integrity:'sha384-MljTnnjbNfka1gAL26lY34YZOckNuIJbdaUQnfuVZvzhaF206oflfCWI0R9PX2m8',ready:()=>root.AccountingTaxTasks?.version==='1.2.4'},
        taxInvoiceDraft: {src:local('accounting_tax_invoice_draft_v5.js?v=cf-5ee46b948e0c7af4940c9859a7cb3208'),integrity:'sha384-ZrJvZUbAoX4Hvu/2JYeWwJvM9WY/OPXddKG6wliGKTn62NenjbkNtRdlHp32ioli',ready:()=>root.CoopTaxInvoiceDraft?.version==='1.1.2'},
        taxInvoiceDraftStyle: {src:local('accounting_tax_invoice_draft_v1.css'),integrity:'sha384-4GevRZtE87tWrbqbYsXMWvx7BtvI93za96VTFcTOjYfYMHMjSbUaQBBdAys3QgHB',style:true},
        // The existing provider serves a rolling script, just as in member management.
        postcode: {src:'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js',ready:()=>typeof root.daum?.Postcode==='function'}
    });
    const pending = new Map();
    function load(key) {
        const asset = assets[key];
        if (!asset) return Promise.reject(new Error('ERP_ASSET_UNKNOWN'));
        if (asset.ready?.()) return Promise.resolve();
        if (pending.has(key)) return pending.get(key);
        const request = new Promise((resolve, reject) => {
            const node = document.createElement(asset.style ? 'link' : 'script');
            let finished = false;
            const settle = error => {
                if (finished) return;
                finished = true;
                root.clearTimeout(timer);
                node.onload = node.onerror = null;
                if (error) { node.remove(); reject(error); } else resolve();
            };
            const timer = root.setTimeout(() => settle(new Error('ERP_ASSET_TIMEOUT')), 20000);
            if (asset.integrity) {
                node.integrity = asset.integrity;
                node.crossOrigin = 'anonymous';
            }
            if (asset.style) {
                node.rel = 'stylesheet';
                node.href = asset.src;
            } else {
                node.src = asset.src;
                node.async = true;
            }
            node.onload = () => settle(asset.style || asset.ready() ? null : new Error('ERP_ASSET_VERSION_MISMATCH'));
            node.onerror = () => settle(new Error('ERP_ASSET_LOAD_FAILED'));
            document.head.appendChild(node);
        }).catch(error => { pending.delete(key); throw error; });
        pending.set(key, request);
        return request;
    }
    root.ErpWorkflowAssets = Object.freeze({load});
})(window);
