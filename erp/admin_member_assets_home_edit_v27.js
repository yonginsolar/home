/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* Fixed optional dependencies. No session, permission or business-data cache. */
(function (root) {
    'use strict';
    const spreadsheet = Object.freeze({
        src: new URL('../shared/vendor/xlsx-0.20.3.full.min.js', document.baseURI).href,
        integrity: 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT'
    });
    const chart = Object.freeze({
        src: 'https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js',
        integrity: 'sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe+6DChMTBJemed7ZnvJ'
    });
    const dashboard = Object.freeze({
        src: new URL('admin_member_dashboard_v2.js?v=20261208-snapshot-1', document.baseURI).href,
        integrity: 'sha384-eIui9/Go23XL+Wur6h4z4JXX3SDZrWuv+BoB6wUy0Vv3bdM1qRXp0MXCNrbkHf52'
    });
    const pdf = Object.freeze({
        src: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
        integrity: 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk'
    });
    const capitalImport = Object.freeze({
        src: new URL('capital_excel_import_v111.js?v=cf-08a696eae81061272191bfe53f8a732c', document.baseURI).href,
        integrity: 'sha384-lg8zTBAYfrLFPaMwOT0JxJfsOapUnIKWkeEoIv44a7kT8ov6IGZ+zLyArtakBpws'
    });
    const capitalMatching=Object.freeze({src:new URL('capital_member_matching.js?v=1.0.0',document.baseURI).href,
        integrity:'sha384-hjV/oKOplGPUOFoX+gRmEwXPfWjB7d/5xua0PqlDAv1wuzu5KLpvNS02M2IsN7nO'});
    const memberWorkbook = Object.freeze({
        src: new URL('member_capital_workbook_v1512.js?v=cf-cc07c20447e6da803b28addacddaf7fb', document.baseURI).href,
        integrity: 'sha384-fG6Y5b4IbcNkgbMSnoFG3k1p0/5tXmpkCCYUncVsYTDcWYRzQL8PZj0AOFgsX7SS'
    });
    const memberExcelEntry = Object.freeze({
        src: new URL('member_excel_entry.js?v=cf-dc4006fe245190722a8fa96b830853f5', document.baseURI).href,
        integrity: 'sha384-2A+EdrQYYHA+4VzXhof4d1jDP8W/nXmpUIzUhfr46H+obTX7LTOzPTDQOCv/9JZo'
    });
    const memberBankImport=Object.freeze({src:new URL('member_bank_import_v123.js?v=cf-acddc0e2d512cfe39ba9b13b97ebbfba',document.baseURI).href,integrity:'sha384-W0XQnZJ5jTnn0l+djGv4dM3qNmO43UlPq7n96O1QZyM+Hd/UDN4X8z++MiSXyOSL'});
    const badgeWorkbench=Object.freeze({src:new URL('admin_badge_workbench_v12.js?v=cf-ec4d2e2c9661f63204e80c46eb82a9b9',document.baseURI).href,integrity:'sha384-WotNhshT1PnEoVhXs1XCs7SikBhyeLatlHz/4H7H+Jp/kfpOBhak9yv10NRq7UbC'});
    const badgeRuleEditor=Object.freeze({src:new URL('admin_badge_rule_editor_v163.js?v=cf-c4296523fa677fb6bccbc7365b87429a',document.baseURI).href,integrity:'sha384-IjxlBk2AoMcxxp4ZzzpVM1YG1EiuHvaz5S08ffI8YBKezpWb6Wk3GFX0owFp89aK'});
    const badgeSeriesEditor=Object.freeze({src:new URL('admin_badge_series_group_editor_v132.js?v=cf-2545d40be97aa4978046b8a5bb2e71d9',document.baseURI).href,integrity:'sha384-rqCnsZ1B1w1NsDVR5tGyKTl76yLNXJfAFAPLKX9ETN4ullA4hByeZGvlucN+Ilev'});
    const badgeSuggestions=Object.freeze({src:new URL('admin_badge_suggestions_v100.js?v=1.0.0',document.baseURI).href,integrity:'sha384-D8Yb9XVh+9t1u8KSAbL+LLwrpV0O33GyP7m900fkHqxgMDQx/96eralOi3EQrXSI'});
    const referralDetail=Object.freeze({src:new URL('member_referral_detail_v11.js?v=cf-70ca61bf8139da9224374dcad1063056',document.baseURI).href,integrity:'sha384-lwwZ3pW0EHpx0mGkvYc16xBPmC4lKVpa6i0ItDWNUXztdtHzoWk9XVRiNPSZAem/'});
    const hcrecReferral=Object.freeze({src:new URL('member_referral_workspace_platform_v1.js?v=cf-70b847779833f454cc9b23ac84384a24',document.baseURI).href,
        integrity:'sha384-DqsbPX+yp07q6MPSaHTfmq+Va9i2Drb6RciwUH7317Q4yWzyWOGwYPuR0UAxtu/j'});
    const siteAssets = Object.freeze([
        Object.freeze({src: new URL('site_editor_patch_v3.js?v=cf-a2cccbfd2ec9a246aa137fd191861e4', document.baseURI).href, integrity: 'sha384-0UcvW+tFN7C/w613mCS7YXk6sNEJWnWrsGFjnkWe0GD8Zz8Oifa9Cdty99xBQGQi', ready: () => root.CoopSiteEditPatch?.version === '1.1.0'}),
        Object.freeze({src: new URL('site_editor_drafts.js?v=1.1.0', document.baseURI).href, integrity: 'sha384-avf0MN4qCGjirM7RyH6TywwTUqp333nFCV4SsJFyRtaeRmmQKwtJzU7csLBKgFJ+', ready: () => typeof root.SiteEditorDrafts?.create === 'function'}),
        Object.freeze({src: new URL('../shared/home_design_sections_v2.js?v=cf-897ff561daadf654cba4697587995e6a', document.baseURI).href, integrity: 'sha384-D9nLS0uX7sJYnv5HQjUvTXo6/UVn+LOHeJXxrHpk/dpGt0njQFLYY71csn+A1vSc', ready: () => typeof root.CoopHomeDesign?.sectionMovable === 'function'}),
        Object.freeze({src: new URL('../shared/site_text_styles.js?v=20261009-17', document.baseURI).href, integrity: 'sha384-QjRL2pjNqVnMgC37LaVoPTXaST81Wrogi/v6nRwDo/zzz0mCX6+YZNAAz6ORU2MH', ready: () => typeof root.CoopTextStyles?.normalize === 'function'}),
        Object.freeze({src: new URL('../shared/participation_image_display.js?v=20261012-2', document.baseURI).href, integrity: 'sha384-BAhSAOuwT81zoUXrZQVqiEgLHCl625ndKclSPUIO9cKHaf9spvIsk1RgPz9Gb04S', ready: () => root.CoopParticipationImages?.version === '1.0.1'}),
        Object.freeze({src: new URL('../shared/activity_photo_viewer.js?v=cf-3d6300acbe3a0f6a612f2bc5c6b7e4d5', document.baseURI).href, integrity: 'sha384-OWABD3PSeUod1Qi8tMaW6Eut/xVeDPc2DjB9jLXruOoYWvgr9yixLODH4LrC11qc', ready: () => root.CoopActivityPhotoViewer?.version === '1.0.1'}),
        Object.freeze({src: new URL('../shared/about_design_layout_v4.js?v=cf-d9d1322edd2e1156dc0e1bab5e42e81', document.baseURI).href, integrity:'sha384-jAqKSePY7moGujVKU+1TRasYmrWbesZ5KJBX7Bori8GUKGVK4yHNM54WaTNRrR1u', ready:()=>root.CoopAboutDesign?.version==='4.0.0'}),
        Object.freeze({src: new URL('about_design_editor_v3.js', document.baseURI).href, integrity:'sha384-miYKx9PJqwDzjbUGGIc3GUcuGIiS973dtjbZWWocojiquPll5SGCQYtn7CwqNzDH', ready:()=>root.CoopAboutDesignEditor?.version==='3.0.0'}),
        Object.freeze({src: new URL('admin_member_site_platform_v20.js?v=cf-df1d705a7c7183b946c51c4cbf31b510', document.baseURI).href, integrity: 'sha384-1d8YG+TZ2xYE6X7ADMwl6HpwOIXAX5UjuNkpu0947gCz2f9octFZqPyj0qxzZ0RF', ready: () => root.AdminMemberSite?.version === '20261231-activity-photo-1'}),
        Object.freeze({src: new URL('site_inline_editor_sections_v4.js?v=cf-00baa39c8ef14dd046fbe051c04553f7', document.baseURI).href, integrity: 'sha384-HfLzilLNIZK1Zmq18qKnht6Y6+cJV+o3ce9FEUDMpgihcRSjlALY+IX7CLvQ15xS', ready: () => root.CoopSiteInlineHost?.version === '20261213-activity-scope-1'}),
        Object.freeze({src: new URL('home_visual_editor.js?v=20261109-photo-intent-1', document.baseURI).href, integrity: 'sha384-RLXZwSudg4gNJIRkbaG6XPQ9PDI8z89Dx4rk37P/l8wtsl0Fxgl5vKn2LfDY/Il1', ready: () => root.CoopHomeVisualEditor?.version === '20261109-photo-intent-1'}),
        Object.freeze({src: new URL('hero_slides_editor_conflicts_v3.js?v=cf-344e0af89d517d865128c775ad066a90', document.baseURI).href, integrity: 'sha384-4hTx2M+v1LpXbpdWkGFjjFO7c9kcnKx9evlyozl582W/nJWBNYnR8ZgVMnMGmpcD', ready: () => typeof root.CoopHeroSlides?.recoverDeck === 'function'}),
        Object.freeze({src: new URL('home_editor_tools.js?v=20261022-help-2', document.baseURI).href, integrity: 'sha384-GKeyhK4B1lBTcORPn8hDRKE46i7r6wPHl92XpZ3UVmRsq9aNjEzWuPOZ+BnZZH9D', ready: () => root.CoopHomeEditorTools?.version === '1.0.3'}),
        Object.freeze({src: new URL('hero_slides_visual.js?v=cf-eb093b535561ff3ed0953b30802c6ae0', document.baseURI).href, integrity: 'sha384-8uDWcFqnuUb8HbdyUqA18dNj6k/2oYKzab4WrOv10V5IAV3rHaI6tSQE1VDj/T10', ready: () => root.CoopHeroVisual?.version === '2.3.1'}),
        Object.freeze({src: new URL('site_admin_groups_v2.js?v=cf-2a8fbf3d73e326f94c37139c9c67bd59', document.baseURI).href, integrity: 'sha384-+MEXvcf4VjgacHg5rGTaB6KAuaptNGBm8oM6RWDFtGpefXlca9NukOXPgLGwMCYe', ready: () => typeof root.ErpSiteAdminGroups?.mount === 'function'}),
        Object.freeze({src: new URL('site_editor_save_safety_v4.js?v=cf-376acbb369f02f6213cb999db18a7e73', document.baseURI).href, integrity:'sha384-2ynWB65daWDsXhsI0DSlwNTZJ+QOjLbEVW5OewLTF765O8nXl4org5qP9Ax+//MW', ready:()=>root.CoopHomepageSaveSafety?.version==='1.2.0'})
    ]);
    const siteLegalAssets = Object.freeze([
        Object.freeze({src: new URL('site_legal_samples.js?v=20261008-1', document.baseURI).href, integrity: 'sha384-8En93aFZlH8BEdzebQ4j4kJzZycfI/wI+t+wVTm3KyhVwDb/9SHzDV9cBcC3s2oq', ready: () => !!root.CoopSiteLegalSamples}),
        Object.freeze({src: new URL('site_legal_editor_v4.js?v=cf-b95ba3e7c56e7936c028417b06c97b7c', document.baseURI).href, integrity: 'sha384-8prBCDlUTcAOPFkT5J41pwZPbvXylpOLeXhBSC5iWKc9ZEwW5cmx6eMPf+W1ZWr/', ready: () => typeof root.CoopSiteLegalEditor?.refreshPreview === 'function'})
    ]);
    const mediaAssets = Object.freeze([
        Object.freeze({src:new URL("../shared/coop_logo_upload_v2.js?v=cf-e1c9485906740dfc6ec1de63f4b3ee4e",document.baseURI).href,integrity:"sha384-R9biOFLRRLO7BoAbIeyTZn3Le05fG6hSlHoHdVkDDAfQV3DUytFjG+MWQss00G2R",ready:()=>typeof root.CoopLogoUpload?.saveSelection==='function'}),
        Object.freeze({src:new URL("../shared/coop_favicon_field.js?v=1.0.1",document.baseURI).href,integrity:"sha384-AOj0Mu1FmXPLQf8LZQowTXOCIsE4s6g3PYVKGvWdRqEwMMMB9ORa+sQ1+lUTiwZl",ready:()=>typeof root.CoopFaviconField?.mount==='function'}),
        Object.freeze({src:new URL("../shared/company_seal_upload.js?v=20261009-17",document.baseURI).href,integrity:"sha384-3/E/tRdpidaFjxEd0SRgmXkTpWV9ogIl+rZrhWlkDP3gzZsNhykcXCsSBXUq2Icl",ready:()=>typeof root.CoopCompanySealUpload?.upload==='function'}),
        Object.freeze({src:new URL("approval_rich_editor.js?v=20261009-8",document.baseURI).href,integrity:"sha384-Hw+53noFZEwJ7I0+9hJkfsPUWUamY6O+vTWY4ypC7ffM2Hi+gIYcnoHwV3EmxO+i",ready:()=>typeof root.ApprovalRichEditor?.loadTiptapModules==='function'}),
        Object.freeze({src:new URL("../shared/notice_attachments_v3.js?v=cf-bf225afb6f597564459d0498d11f4e0f",document.baseURI).href,integrity:"sha384-gVtGPXvpq8yNUeODHsetg3sxHLHgF7UukicSPL0iEUKOq+EFFpeGuB1/nTE9876W",ready:()=>typeof root.NoticeAttachments?.canDownload==='function'})
    ]);
    const certificateAssets = Object.freeze([
        Object.freeze({src:new URL("../shared/certificate_template_v1_4.js",document.baseURI).href,integrity:"sha384-DLwS+eif/ZQnZGWHRE/3nrMFdh95ueJFAFPKK0Jwmy4o6g9J0SAIfdiDoPtr4BE/",ready:()=>root.CoopCertificateTemplate?.version==='1.4.0'}),
        Object.freeze({src:new URL("../cert_generator_print_v2.js",document.baseURI).href,integrity:"sha384-gkrKKIJ/NAACYBWbUOsLowl64dTt5QROXuexTr8XQm3Dn5zEPtquOh9q004B2GNU",ready:()=>typeof root.generateContributionCert==='function'}),
        Object.freeze({src:new URL("../shared/contribution_cert_preview_v1_4_2.js?v=cf-0318fcf7587f6ffd4ef4992addbfb751",document.baseURI).href,integrity:"sha384-ExtCxGRA3TMUA7nl9Y3FO0uLPyi/KhaDJoOAhL7oiBCEGJ7GsDd6EdKHQIL/wCe/",ready:()=>typeof root.ContributionCertPreview?.start==='function'}),
        Object.freeze({src:new URL("../shared/member_confirmation.js?v=cf-3f0f00f6ede08349a8d53d4f30d98ee7",document.baseURI).href,integrity:"sha384-ccg0oYkjjR4jwChUw0VeQ+8tUg7rnRIazRTMeWqdjf8u/ICEIISmXRvg4Sgusgma",ready:()=>typeof root.MemberConfirmation?.open==='function'})
    ]);
    const address = Object.freeze({src:'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js'});
    const writeReceiptAsset = Object.freeze({src:new URL("../shared/erp_request_receipt_v1.js?v=cf-766776673f93edec9df1eb93ba021f78",document.baseURI).href,
        integrity:"sha384-u3qKgkf4XhKTzrobi0t24KGKGw4s/27aZxZuyYlTsZUoaqLirqPKrf6ziysdzuZM",ready:()=>typeof root.CoopWriteReceipt?.create==='function'});
    const pending = new Map();
    const groups=Object.freeze({
      "site": [
        "home_visual_editor.css",
        "hero_slides_visual.css",
        "site_admin_v2.css",
        "site_admin_energy_scroll_v1.css",
        "about_design_layout_v3.css",
        "coop_about_presentation_v1.css",
        "coop_about_presentation_v1.js",
        "coop_capital_shortcut_v1.js",
        "public_image_index.js",
        "image_display.js"
      ],
      "documents": [
        "site_admin_v2.css"
      ],
      "dividend": [
        "dividend_workflow.js",
        "dividend_legacy_safety.js",
        "dividend_policy.js",
        "dividend_next_action.js"
      ],
      "notifications": [
        "member_notification_admin.css",
        "member_notification_admin_v1_2_1.js"
      ],
      "admission": [
        "member_admission_policy.js"
      ],
      "roster": [
        "member_admission_policy.js",
        "member_application_manage.js",
        "member_admission_admin.js",
        "child_direct_admin.js"
      ],
      "guardian": [
        "guardian-admin.js",
        "child_direct_admin.js"
      ],
      "sms": [
        "member_sms_export.js"
      ],
      "capital": [
        "member_admission_policy.js",
        "member_capital_settings_v2.js"
      ],
      "corporate": [
        "corporate_number_input.js"
      ],
      "pin": [
        "member_export_pin.js"
      ],
      "referral": [
        "referral_admin_legacy_adapter_v1.js"
      ],
      "demographics": [
        "member_demographics.js"
      ]
    });
    const deferred=Object.freeze({
        "home_visual_editor.css":{src:new URL("home_visual_editor.css?v=20261109-editor-usability-1",document.baseURI).href,integrity:"sha384-2em/jUV8jI8l72QLHIrW/IWIxmCXDi3wOBl6A+uOn4EoSabINRNVHHY7MgsL2bCp",style:true},
        "hero_slides_visual.css":{src:new URL("hero_slides_visual.css?v=cf-79eb48e4055f5fa1cb8dafb45ab2457e",document.baseURI).href,integrity:"sha384-NS0JNaz8uhhqUEcxuiTs2E6bPyeI6GdY5vVO2lj1Frx4if0vmON3E+1xJFh8Y2TZ",style:true},
        "site_admin_v2.css":{src:new URL("./site_admin_v2.css?v=2.0.1",document.baseURI).href,integrity:"sha384-eZRetsavMUB23qf6dbg2HEwg/c4Isu4TeRDI03rS8YELa/QsPuu2EAImfgxFGM0o",style:true},
        "site_admin_energy_scroll_v1.css":{src:new URL("./site_admin_energy_scroll_v1.css",document.baseURI).href,integrity:"sha384-kA6YX+JhItkkoBz7UaJo34hW67a27EvnBAXAXBjtQhys/O/MosTIa2IOA8AfCund",style:true},
        "about_design_layout_v3.css":{src:new URL("/shared/about_design_layout_v3.css",document.baseURI).href,integrity:"sha384-GOrjqflkDaj9GifF34KKAmgK9s8tDvqJpwisG3gSvPB4y6SdIpgGR0X0Xn1B2rXa",style:true},
        "coop_about_presentation_v1.css":{src:new URL("/shared/coop_about_presentation_v1.css?v=1",document.baseURI).href,integrity:"sha384-XPDw6+DuBSgWanDT8U6y7oWM0lfi8+K/Y9no1dtCghWdkPON3mH9PrFP1FLWA7oV",style:true},
        "coop_about_presentation_v1.js":{src:new URL("/shared/coop_about_presentation_v1.js?v=1",document.baseURI).href,integrity:"sha384-9P+LxX8QEWPU2/K2VU6DW0JXkSjyh6sohVA9P7UNfkkZkPcMeQ5UqIKhLbBvxrTR",loaded:true},
        "coop_capital_shortcut_v1.js":{src:new URL("/shared/coop_capital_shortcut_v1.js?v=1",document.baseURI).href,integrity:"sha384-NrNotHYohgx37k7R0yztXs9x7T7xqA7r15OW5URW7VrLXbntjPlrc6qG2Ai+WoQl",loaded:true},
        "public_image_index.js":{src:new URL("../shared/public_image_index.js?v=20261012-1",document.baseURI).href,integrity:"sha384-tlClrHDXNwTJxxPbg0fHoRmV3qxa5QZOpmN1C1YoTuQvWpsKwx9RBwmMg409etFA",loaded:true},
        "image_display.js":{src:new URL("../shared/image_display_v5.js?v=cf-9fbcb2df9f07d0fac690710ecf688e67",document.baseURI).href,integrity:"sha384-e3EpSPkmiurhBfVbrgI7vfGqXgpW1UQ4D4znAlwlOKWx8Zs5KZyQQwlRdC2iIKOh",loaded:true},
        "dividend_workflow.js":{src:new URL("dividend_workflow_v20261225_1.js?v=cf-29f7ef4387f94315fb517542c37cd1a9",document.baseURI).href,integrity:"sha384-tzjxC6LD/dOWMiJjV2UW1IVT2UqC2DtSptYA1eRK0hG38l0x/n6UyBsHdQAUdLk7",loaded:true},
        "dividend_legacy_safety.js":{src:new URL("dividend_legacy_safety.js?v=cf-1e8cb7ad64aac94af77d6e25c2015741",document.baseURI).href,integrity:"sha384-KDf2V9rQRP7tofshhn0Jt1IQFPR3cbdNQukRuEkvvJAcqDMKBBt1ZRLX2pSs55BC",loaded:true},
        "dividend_policy.js":{src:new URL("dividend_policy.js?v=1.0.0",document.baseURI).href,integrity:"sha384-5IWika7+CSj08VLzNWnCBnva1BFcnkKLVPpGoEbZij3dMuYg19Jc7na6bNrdzZ4t",loaded:true},
        "dividend_next_action.js":{src:new URL("dividend_next_action.js?v=20261120-hwaseong-guide-1",document.baseURI).href,integrity:"sha384-gtOQC4xmB6vEYEBCvtfIDemyc9tZFpwxUn7DWU7PMTTvaC2lH5qQirzvJoDiQsFg",loaded:true},
        "member_notification_admin.css":{src:new URL("member_notification_admin.css?v=20261019-provider-1",document.baseURI).href,integrity:"sha384-n/vi014ZOEdQmaSPHomiJUMoFElR3ZV8NZfrPpPz1SDNbOezGyzoiQ9Sdx/A1F1Q",style:true},
        "member_notification_admin_v1_2_1.js":{src:new URL("member_notification_admin_v1_3.js?v=cf-88313539b58eaad4a37d6076d1f3e22c",document.baseURI).href,integrity:"sha384-1Cat5H/OrBCFpFbJesbAHjZulsOAJl5RZRqbP621WM+PMw+N8u1Q4/4rBSRGnWzE",loaded:true},
        "member_admission_policy.js":{src:new URL("member_admission_policy_v121.js?v=1.2.1",document.baseURI).href,integrity:"sha384-LDJ6Mn92PGFXrI4hL7dqINzsv+lRyGZkKG5IZYiME/fAIxU34Fq4f3VyszcqgJ4i",loaded:true},
        "member_application_manage.js":{src:new URL("member_application_manage_v131.js?v=cf-fade6dc1e98b08bb2de155e3a01be130",document.baseURI).href,integrity:"sha384-jbIWpkPOQSnkGMuoxYmK+gUy+SQ/nv5UdrLpaLrvwoXbmicPRvBcxTsDgV/kKPxA",loaded:true},
        "member_admission_admin.js":{src:new URL("member_admission_admin_v133.js?v=1.3.3",document.baseURI).href,integrity:"sha384-waMVB5iIVm5fpPMk4xsuB6kSLaqPs4sVNW+ur0/wt+M9w1YbLFkGCYEzRoJZv7CS",loaded:true},
        "child_direct_admin.js":{src:new URL("../shared/child_direct_admin_v112.js?v=cf-72a7adc42a7aa86647a1f54ba79af7fd",document.baseURI).href,integrity:"sha384-SFgrAqJbkJxoNHvw1+KTch9cg0VI0qHdkb2DDPU+r7/cxmqqXJQqeitefUoJycE1",loaded:true},
        "guardian-admin.js":{src:new URL("../shared/guardian-admin_v103.js?v=cf-c7e811a775f49e53a3266e59b142c921",document.baseURI).href,integrity:"sha384-eehHNdkCwTUHGcUdazWytqwGzpfFEBxRfYeU5JWIFmHRkxYvNsla2ytbQyVvFlvz",loaded:true},
        "member_sms_export.js":{src:new URL("member_sms_export.js?v=1.0.0",document.baseURI).href,integrity:"sha384-kXLOfUcIafa20aVK9dsCB8wLGvkgaP05naD1tg/3qDtj+u3f/MHtlvgeOUmNChHQ",loaded:true},
        "member_capital_settings_v2.js":{src:new URL("member_capital_settings_v2.js?v=cf-1b8d0932cdc0411ee4a114de780c32b1",document.baseURI).href,integrity:"sha384-UGhVo9Ace7XE/7JZzOLy9VfMFEZeXYysRP8Bd6G4ZC5caQAO02GszlJFI4ovDxSp",loaded:true},
        "corporate_number_input.js":{src:new URL("/erp/corporate_number_input.js?v=20261114-registry-2",document.baseURI).href,integrity:"sha384-/UVCDxd+ZB9pae+tQdWiaX6joFu56Z8p58bQ3VP2yzzZHN6VUBgWIu2f+/itVwaQ",loaded:true},
        "member_export_pin.js":{src:new URL("member_export_pin.js?v=cf-2faeaf35e29884e69c5e6c77aadcd47d",document.baseURI).href,integrity:"sha384-NnIaYN2c6fJ4PF/adoepU+OzkkKqZ6xWovKqGKN60t+14dZlwV5g87RckhY9mLwe",loaded:true},
        "referral_admin_legacy_adapter_v1.js":{src:new URL("referral_admin_legacy_adapter_v1.js?v=1",document.baseURI).href,integrity:"sha384-V3Fb452YgwVg7ZlgVNvkOPfgSUs74zdJYJrVF2+kRuK14RFzQzCED7nJExCS+fVH",loaded:true},
        "member_demographics.js":{src:new URL("member_demographics.js?v=cf-c226749533d982fe5bf1d4449c65fad4",document.baseURI).href,integrity:"sha384-byXDGvrDIUGs+XT0hxaJAipckp+mrpl/ZsGSAELCcU4ZdEMuIDD6nSek+/97/nO2",loaded:true}
    });
    function ready() { return root.XLSX?.version === '0.20.3' && typeof root.XLSX?.read === 'function' && typeof root.XLSX?.writeFile === 'function'; }
    function ensureAsset(key, asset, isReady) {
        if (isReady()) return Promise.resolve();
        if (pending.has(key)) return pending.get(key);
        const request = new Promise((resolve, reject) => {
            const script = document.createElement(asset.style?'link':'script');
            let finished = false;
            const settle = (error) => {
                if (finished) return;
                finished = true;
                root.clearTimeout(timer);
                script.onload = script.onerror = null;
                if (error) { script.remove(); reject(error); } else resolve();
            };
            const timer = root.setTimeout(() => settle(new Error(key + '_LOAD_TIMEOUT')), key==='MANAGED_DELETE'?10000:20000);
            if(asset.style){script.rel='stylesheet';script.href=asset.src;}
            else{script.src=asset.src;script.async=true;}
            if (asset.integrity) { script.integrity = asset.integrity; script.crossOrigin = 'anonymous'; }
            script.onload = () => settle(asset.style||asset.loaded||isReady() ? null : new Error(key + '_VERSION_MISMATCH'));
            script.onerror = () => settle(new Error(key + '_LOAD_FAILED'));
            document.head.appendChild(script);
        }).catch(error => { pending.delete(key); throw error; });
        pending.set(key, request);
        return request;
    }
    function ensureManagedActions() {
        return ensureAsset('MANAGED_DELETE',{src:new URL('site_managed_actions_v3.js?v=cf-6d8ee35e1551d07b3281591557b70077',document.baseURI).href,integrity:'sha384-lcJ8atdv2Kvh+FBPLNYB9iOK0y0/cz/PHI4PLVXL+pQNIgDoro7lG9p+GDnIJ1w2'},()=>root.HomepageManagedActions?.version==='1.0.2');
    }
    async function ensureProtectedXlsx(){
        await ensureAsset('PROTECTED_XLSX',{src:new URL('../shared/xlsx_password_protect.js?v=cf-75572aecc66acec28160eb6a9dadf2df',document.baseURI).href,
            integrity:'sha384-/07TZ9/3570fdL5DnQ6Pi4Ke+hUk9O1AUM2zhxIoUqnJpRkgN+uqWd2UpbytN67A'},()=>root.CoopXlsxProtection?.version==='1.0.0');
        return root.CoopXlsxProtection;
    }
    function ensureReviewPrivacy(){return ensureAsset('EXPORT_PRIVACY',{src:new URL('export_privacy_v1.js?v=cf-346e766ef893e9b59e07ae59ceaedc7a',document.baseURI).href,integrity:'sha384-8ytRYUZSOpUxwbOMPVdCzWT9ewOkocvBbeboHI87NQmS3Tp9MBAo8KtruO+xmUHI'},()=>root.ErpExportPrivacy?.version==='1.0.0');}
    function ensureSpreadsheet() { return ensureAsset('SPREADSHEET', spreadsheet, ready); }
    function ensureFeature(name) {
        const keys=groups[name];if(!Array.isArray(keys)||keys.some(key=>!deferred[key]))return Promise.reject(Error('MEMBER_FEATURE_UNKNOWN'));
        // The lists contain definitions only; mounting happens after all dependencies and permission checks.
        return Promise.all(keys.map(key=>ensureAsset('FEATURE:'+key,deferred[key],()=>false)));
    }
    const media = i => ensureAsset('MEDIA_'+i,mediaAssets[i],mediaAssets[i].ready);
    const ensurePhotoInput = () => ensureAsset('PHOTO_INPUT',{src:new URL('/shared/photo_input_v1.js?v=cf-78562fd69c0b5aebf01027eae7df924d',document.baseURI).href,integrity:'sha384-0hqtjUHow5w71Vtj+2/MmG518H62hGpSThi485VG/dc3aMKIQfti5HOsNVq8ZjT1'},()=>root.CoopPhotoInput?.version==='1.0.0');
    const ensureBranding = () => Promise.all([ensurePhotoInput(),...[0,1,2].map(media)]);
    const ensureRichEditor = () => media(3);
    const ensureFileRetry=()=>ensureAsset('UPLOAD_RETRY',{src:new URL('../shared/file_retry_v2.js?v=cf-781c0715303c851f0133b07fc4e36732',document.baseURI).href,
        integrity:'sha384-I8yME3pufZoSIJKRBi23JKfDg8wogK8OPnucD2sIyOBtIKNOZrIzXCpQDRVBrAk6'},()=>typeof root.CoopFileRetry?.begin==='function');
    const ensureNoticeTools = () => Promise.all([media(3),media(4)]);
    const ensureActivityPhotoViewer = () => ensureAsset('SITE_5',siteAssets[5],siteAssets[5].ready);
    async function ensureCertificateViewer() {
        await ensureAsset('CERTIFICATE_VIEWER', {src:new URL('/erp/registry_preview_sheets_v3.js?v=cf-c26559298e1d37901b9f6e206a6d78c0',document.baseURI).href,
            integrity:'sha384-qZW387gXEFgSe5KUSszJaUMddqBT5mWxFnsYcVk+UvRarLZi1a2t7FCTW4Vq26dC'},()=>typeof root.CoopRegistryPreviewSheets?.prepare==='function');
        await root.CoopRegistryPreviewSheets.prepare();
        return root.CoopRegistryPreviewSheets;
    }
    function ensureCertificatePreview() { return Promise.all(certificateAssets.map((a,i)=>ensureAsset('CERTIFICATE_'+i,a,a.ready))); }
    function ensureWriteReceipt() { return ensureAsset('WORK_RESULT',writeReceiptAsset,writeReceiptAsset.ready); }
    function ensureAddress() { return ensureAsset('ADDRESS',address,()=>typeof root.daum?.Postcode==='function'); }
    function ensureMemberImportExamples() {
        const asset={src:new URL('member_import_rows_v110.js?v=cf-4af55f4baffe9cdf6555a7fe6b0d1116',document.baseURI).href,
            integrity:'sha384-1A4bdSAngYGVCnHgWFNFw268knXEJTcLNS8rDzKa29Jj88uRFo/u8MTOhJyW9gQb'};
        return ensureAsset('MEMBER_IMPORT_EXAMPLES',asset,()=>root.MemberImportExamples?.version==='1.1.0');
    }
    async function ensureCapitalImport() {
        // Parsers use the row helpers only when the caller opens or reads a workbook.
        await Promise.all([
            ensureMemberImportExamples(),
            ensureAsset('CAPITAL_MATCHING',capitalMatching,()=>root.CapitalMemberMatching?.version==='1.0.0'),
            ensureAsset('CAPITAL_IMPORT', capitalImport, () => root.CapitalExcelImport?.version === '1.1.1')
        ]);
        return root.CapitalExcelImport;
    }
    async function ensureMemberWorkbook() {
        await Promise.all([
            ensureCapitalImport(),
            ensureAsset('MEMBER_WORKBOOK', memberWorkbook, () => root.MemberCapitalWorkbook?.version === '1.5.12')
        ]);
        return root.MemberCapitalWorkbook;
    }
    async function ensureMemberExcelEntry() {
        await ensureAsset('MEMBER_EXCEL_ENTRY', memberExcelEntry, () => root.MemberExcelEntry?.version === '1.2.2');
        return root.MemberExcelEntry;
    }
    async function ensureMemberBankImport(){await Promise.all([ensureMemberImportExamples(),ensureAsset('MEMBER_BANK_IMPORT',memberBankImport,()=>root.MemberBankImport?.version==='1.2.3')]);return root.MemberBankImport;}
    async function ensureBadgeWorkbench(){await ensureAsset('BADGE_WORKBENCH',badgeWorkbench,()=>root.AdminBadgeWorkbench?.version==='1.1.0');return root.AdminBadgeWorkbench;}
    async function ensureBadgeRuleEditor(){await ensureAsset('BADGE_RULE_EDITOR',badgeRuleEditor,()=>root.AdminBadgeRuleEditor?.version==='1.6.1');return root.AdminBadgeRuleEditor;}
    async function ensureBadgeSuggestions(){await ensureAsset('BADGE_SUGGESTIONS',badgeSuggestions,()=>root.AdminBadgeSuggestions?.version==='1.0.0');return root.AdminBadgeSuggestions;}
    async function ensureBadgeSeriesEditor(){await ensureAsset('BADGE_SERIES_EDITOR',badgeSeriesEditor,()=>root.AdminBadgeSeriesGroupEditor?.version==='1.3.0');return root.AdminBadgeSeriesGroupEditor;}
    async function ensureMemberReferralDetail(){await ensureAsset('MEMBER_REFERRAL_DETAIL',referralDetail,()=>root.MemberReferralDetail?.version==='1.1.1');return root.MemberReferralDetail;}
    function ensurePdf() {
        return ensureAsset('PDF', pdf, () => root.jspdf?.jsPDF?.version === '2.5.1');
    }
    async function ensureHcrecReferralWorkspace(){
        await ensureAsset('HCREC_REFERRAL_WORKSPACE',hcrecReferral,()=>root.HcrecReferralWorkspace?.version==='1.5.1');
        return root.HcrecReferralWorkspace;
    }
    async function ensureHwaseongActivityPoints(){
        await ensureAsset('HWASEONG_ACTIVITY_POINTS',{src:new URL('../shared/activity_points_v9.js?v=cf-69a32d97b0a692778bc2fe2d40b37c3d',document.baseURI).href,
            integrity:'sha384-iwJ7F0+clZQnvTD8VsrC8Mvi6RcYuxQCGmOiLCOSAM7oUbpsdGYWqYK7cqT2mTnO'},()=>root.HwaseongActivityPoints?.version==='9.0.4');
        return root.HwaseongActivityPoints;
    }
    async function ensurePointsQr(){
        await ensureAsset('POINTS_QR',{
            src:'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
            integrity:'sha512-CNgIRecGo7nphbeZ04Sc13ka07paqdeTu0WR1IM4kNcpmBAUSHSQX0FslNhTDadL4O5SAGapGt4FodqL8My0mA=='
        },()=>typeof root.QRCode==='function'&&!!root.QRCode.CorrectLevel);
        return root.QRCode;
    }
    async function ensureDashboard() {
        await ensureAsset('DASHBOARD', dashboard, () => typeof root.AdminMemberDashboard?.load === 'function');
        return root.AdminMemberDashboard;
    }
    function ensureDashboardPresentation() {
        return Promise.all([ensureAsset('CHART',chart,()=>root.Chart?.version==='4.5.1'),ensureFeature('demographics')]);
    }
    async function ensureSite() {
        // Definitions may arrive together; visual adapters require the shared helpers first.
        await Promise.all([ensurePhotoInput(),ensureFeature('site'),
            ...siteAssets.slice(0, 7).map((asset, index) => index===5?null:ensureAsset('SITE_' + index, asset, asset.ready))]);
        await Promise.all(siteAssets.slice(7).map((asset, index) => ensureAsset('SITE_' + (index + 7), asset, asset.ready)));
        return root.AdminMemberSite;
    }
    async function ensureSiteLegal() {
        await Promise.all(siteLegalAssets.map((asset,index) => ensureAsset('SITE_LEGAL_' + index,asset,asset.ready)));
        return root.CoopSiteLegalEditor;
    }
    function showBootFailure() {
        const gate = document.getElementById('admin-boot-gate');
        const card = document.getElementById('adminBootCard');
        if (!gate || !card) return;
        gate.classList.remove('hidden');
        gate.setAttribute('aria-busy', 'false');
        card.classList.add('is-error');
        card.querySelector('.spinner-border')?.remove();
        const title = card.querySelector('h3');
        if (title) title.textContent = '관리 화면을 불러오지 못했습니다';
        const message = document.getElementById('adminBootMessage');
        if (message) message.textContent = '연결을 확인한 뒤 다시 시도해 주세요.';
        if (!card.querySelector('[data-boot-retry]')) {
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'btn btn-primary mt-3';
            retry.dataset.bootRetry = '1';
            retry.textContent = '다시 불러오기';
            retry.onclick = () => root.location.reload();
            card.appendChild(retry);
        }
    }
    root.AdminMemberAssets = Object.freeze({ ensureFileRetry, ensureCertificateViewer, ensureManagedActions, ensureReviewPrivacy, ensureProtectedXlsx, ensureSpreadsheet, ensureBranding, ensureRichEditor, ensureNoticeTools, ensureActivityPhotoViewer, ensureCertificatePreview, ensureWriteReceipt, ensureAddress, ensureMemberImportExamples, ensureCapitalImport, ensureMemberWorkbook, ensureMemberExcelEntry, ensureMemberBankImport, ensureBadgeWorkbench, ensureBadgeRuleEditor, ensureBadgeSeriesEditor, ensureBadgeSuggestions, ensureMemberReferralDetail, ensureHcrecReferralWorkspace, ensureHwaseongActivityPoints, ensurePointsQr, ensurePdf, ensureFeature, ensureDashboard, ensureDashboardPresentation, ensureSite, ensureSiteLegal, showBootFailure });
    const params=new URLSearchParams(root.location.search);
    if((!params.has('scope')||params.get('scope')==='member_admin')&&(!params.has('tab')||params.get('tab')==='dashboard')&&!params.has('entry'))
        void ensureDashboard().catch(()=>{});
})(window);
