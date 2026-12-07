# Changelog - Odoo 19 → Odoo 20 Migration

## Overview
This document outlines all changes made to migrate the `tv_direct_print_management` module from Odoo 19 to Odoo 20.

The official `odoo-bin upgrade_code` scripts shipped with Odoo 20 (`odoo/upgrade_code/`) were run on the module first, then every remaining usage of the Odoo base (`base`, `web`, `account_reports`) was checked against the Odoo 20 Community/Enterprise sources and adapted by hand.

---

## 1. Module Version Update

**File**: `__manifest__.py`

- **Change**: Updated module version from `19.0.1.0.0` to `20.0.1.0.0`
- **Change**: `security/ir.model.access.csv` replaced by `security/ir.access.csv` (loaded right after `security/direct_print_security.xml`)
- **Impact**: No functional change

---

## 2. Security: `ir.model.access` / `ir.rule` → `ir.access`

**Files**:
- `security/ir.model.access.csv` (removed)
- `security/ir.access.csv` (new)
- `security/direct_print_security.xml` (record rules removed, `group_pdf_preview` kept)

**Changes**:
- Converted with the official `19.4-00-ir-access` upgrade script
- The access rights and both global record rules (multi-company, own/company-wide printers) are now `ir.access` records
- The former `base.group_system` line is merged into the `base.group_user` permission (administrators are internal users, they had the same `crud` rights)

**Reason**:
- Odoo 20 removed the `ir.model.access` and `ir.rule` models, replaced by the single `ir.access` model (an `ir.access` without group is a restriction, like a global record rule)

**Impact**: Same permissions as before (internal users: full access on their own and company-wide printers of their companies)

**Code Example**:
```csv
# Before (Odoo 19) - ir.model.access.csv + ir.rule records
id,name,model_id:id,group_id:id,perm_read,perm_write,perm_create,perm_unlink
access_printer_configuration_user,printer.configuration.user,model_printer_configuration,base.group_user,1,1,1,1
access_printer_configuration_manager,printer.configuration.manager,model_printer_configuration,base.group_system,1,1,1,1

# After (Odoo 20) - ir.access.csv
id,name,model_id,group_id/id,operation,domain
access_printer_configuration_user,printer.configuration.user,printer.configuration,base.group_user,crud,
printer_configuration_company_rule,Printer Configuration: multi-company,printer.configuration,,crud,"[('company_id', 'in', company_ids)]"
printer_configuration_user_rule,Printer Configuration: user access,printer.configuration,,crud,"['|', ('user_id', '=', user.id), ('user_id', '=', False)]"
```

---

## 3. Deprecated / Removed Python API Changes

### 3.1 System Parameters

**File Modified**: `models/ir_actions_report.py`

**Changes**:
- `ir.config_parameter.get_param()` replaced by `get_bool()`

**Reason**: `get_param` / `set_param` were removed in Odoo 20 (the settings field is now stored with `set_bool`)

**Impact**: `is_direct_print_enabled()` returns `True` / `False` as before

**Code Example**:
```python
# Before (Odoo 19)
return self.env["ir.config_parameter"].sudo().get_param(
    "tv_direct_print_management.enabled", False
)

# After (Odoo 20)
return self.env["ir.config_parameter"].sudo().get_bool(
    "tv_direct_print_management.enabled"
)
```

### 3.2 Report Overrides

**File**: `models/ir_actions_report.py`

**Status**: ✅ No changes required
- `ir.actions.report.report_action(docids, data=None, config=True)`: same signature
- `account.report.dispatch_report_action(options, action, action_param=None, on_sections_source=False)`: same signature
- `ir_actions_account_report_download` action type and `export_to_pdf` file generator unchanged

---

## 4. JavaScript / OWL 3

### 4.1 Print Preview Dialog

**Files Modified**:
- `static/src/report/direct_print_preview_dialog.js`
- `static/src/report/direct_print_preview_dialog.xml`

**Changes**:
- `static props` / `static defaultProps` replaced by `props = useProps({...})` with `t` types (defaults given with `.optional(default)`)
- `useState` replaced by `proxy` (official `owl3-migration` script)
- `useService("notification")` / `useService("orm")` replaced by `usePlugin(NotificationPlugin)` / `usePlugin(ORM)`
- `useRef("iframe")` + `t-ref="iframe"` replaced by `signal.ref()` + `t-ref="this.iframeRef"`, read with `this.iframeRef()`
- Template expressions prefixed with `this.`, `t-esc` replaced by `t-out`

**Reason**: Odoo 20 uses OWL 3: `static props` are no longer read (the dialog would have received no props), services are plugins, refs are signals

**Code Example**:
```javascript
// Before (Odoo 19)
static props = {
    close: Function,
    action: Object,
    defaultPrinter: { type: [Object, Boolean], optional: true },
    ...
};
static defaultProps = { autoPrint: true, defaultPrinter: false, previewMode: "html", userContext: {} };
this.iframeRef = useRef("iframe");
this.orm = useService("orm");

// After (Odoo 20)
props = useProps({
    close: t.function(),
    action: t.object(),
    defaultPrinter: t.or([t.object(), t.boolean()]).optional(false),
    autoPrint: t.boolean().optional(true),
    previewMode: t.string().optional("html"),
    userContext: t.object().optional(() => ({})),
    ...
});
this.iframeRef = signal.ref();
this.orm = usePlugin(ORM);
```

### 4.2 Report Handlers

**Files Modified**:
- `static/src/report/direct_print_handler.js` (QWeb PDF reports)
- `static/src/report/account_report_print_handler.js` (accounting reports PDF export)

**Changes**:
- `env.services.dialog/orm/ui` replaced by `usePlugin(DialogPlugin/ORM/UIPlugin)`, taken before the first `await` (the handlers run in the action scope)
- Account report handler: the Odoo fallback (`ir_actions_account_report_download`) is called back in the action scope (`useScope().run(...)`), because the Odoo 20 default handler itself uses `usePlugin`
- QWeb handler: also intercepts `qweb-pdf-<engine>` reports (e.g. `qweb-pdf-wkhtmltopdf`, `qweb-pdf-paper-muncher`)

**Reason**:
- `env.services` is a temporary compatibility layer in Odoo 20
- Odoo 20 added pluggable PDF engines: a PDF report type is now `qweb-pdf` or `qweb-pdf-<engine>`

**Impact**: Same workflow (preview dialog with auto print, Download PDF, Close; fallback to the standard download when disabled or on error)

### 4.3 PDF Engine Check

**File Modified**: `static/src/report/report_utils.js`

**Changes**:
- `checkWkhtmltopdf()` (`/report/check_wkhtmltopdf`) replaced by `checkPdfEngineState(engineName)` (`/report/get_pdf_engine_state`), cached per engine
- New helper `getReportPdfEngine(reportType)`

**Reason**: The `/report/check_wkhtmltopdf` route was removed in Odoo 20 (the previous call failed, so the preview never opened)

**Code Example**:
```javascript
// Before (Odoo 19)
checkWkhtmltopdf.statusProm ||= rpc("/report/check_wkhtmltopdf");

// After (Odoo 20)
checkPdfEngineState.statusProms[key] ||= rpc(
    "/report/get_pdf_engine_state",
    engineName ? { engine_name: engineName } : {}
);
```

---

## 5. Icons

**File Modified**: `static/src/report/direct_print_preview_dialog.xml`

**Changes**:
- Font Awesome icons replaced by Material Symbols (official `19.5-00-material-symbols-icons` script)
  - `fa fa-print` → `<i class="oi" data-icon="print"/>`
  - `fa fa-download` → `<i class="oi" data-icon="download"/>`
  - `fa fa-spinner fa-spin fa-2x` → `<i class="oi oi-spin oi-2x" data-icon="progress_activity"/>`

---

## 6. Views and Settings

**Files**: `views/printer_configuration_views.xml`, `views/res_config_settings_views.xml`, `views/menu_views.xml`

**Status**: ✅ No changes required
- `base.menu_administration`, `base.res_config_settings_view_form` (`<app>` / `<block>` / `<setting>`) still exist
- `res.groups.implied_ids` (settings toggle of `group_pdf_preview`) unchanged

---

## Summary of Breaking/Non-Breaking Changes

### Breaking Changes in Odoo 20 - All Addressed
1. ✅ `ir.model.access` / `ir.rule` - **FIXED** - Replaced with `ir.access`
2. ✅ `get_param()` - **FIXED** - Replaced with `get_bool()`
3. ✅ OWL 3 (`useProps`, `proxy`, signal refs, `this.` in templates) - **FIXED**
4. ✅ Services → plugins (`usePlugin`) in the dialog and both handlers - **FIXED**
5. ✅ `/report/check_wkhtmltopdf` removed - **FIXED** - `/report/get_pdf_engine_state`
6. ✅ `qweb-pdf-<engine>` report types - **FIXED** - Intercepted
7. ✅ Font Awesome icons - **FIXED** - Material Symbols

### Non-Breaking Changes - No Action Required
- `printer.configuration` model, views and menus
- `report_action` / `dispatch_report_action` overrides
- `/report/download` and `/account_reports` endpoints used to fetch the PDF
- Dialog SCSS

---

## Testing Checklist

- [x] Module installation completes without errors (with `account_reports`)
- [x] Settings toggle stores the parameter and adds/removes `group_pdf_preview` on internal users
- [x] `report_action` returns `direct_print_enabled` and the default printer
- [x] Balance Sheet PDF export action carries the direct-print metadata; XLSX export untouched
- [x] Default printer resolution (user printer first, then company-wide)
- [x] Access: other users only see their own and company-wide printers
- [x] JavaScript / XML files syntax, backend assets bundle builds

---

## Migration Notes

### For Developers
- Read system parameters with `get_str` / `get_bool` / `get_int` / `get_float`
- Declare access rights and record rules in `security/ir.access.csv`
- Write OWL 3 components (`useProps`, signal refs, `this.` in templates) and use plugins (`usePlugin`) instead of services; in action handlers take the plugins before the first `await`

### For System Administrators
- Standard Odoo upgrade procedure; the "Direct Print Preview" setting and the printer configurations are kept

### For End Users
- No functional change, icons follow the Odoo 20 style

### Known Limitation (unchanged from Odoo 19)
- Creating or setting a second default printer for the same user and company raises "Only one default printer is allowed per user and company.": the constraint is checked before the previous default is unset

---

## References

- Odoo 20 upgrade scripts: `odoo/upgrade_code/` (`19.4-00-ir-access`, `19.5-00-material-symbols-icons`, `owl3-migration`)
- [Odoo 20 Documentation](https://www.odoo.com/documentation/master/)

---

## Version Information

- **Module**: tv_direct_print_management
- **Previous Version**: 19.0.1.0.0
- **Current Version**: 20.0.1.0.0
- **Migration Date**: 2026-12-02
- **Status**: ✅ Complete
