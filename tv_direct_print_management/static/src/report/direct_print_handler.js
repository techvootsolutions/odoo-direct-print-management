import { usePlugin } from "@odoo/owl";
import { DialogPlugin } from "@web/core/dialog/dialog_plugin";
import { ORM } from "@web/core/orm_plugin";
import { registry } from "@web/core/registry";
import { UIPlugin } from "@web/core/ui/ui_plugin";
import { user } from "@web/core/user";
import { DirectPrintPreviewDialog } from "./direct_print_preview_dialog";
import {
    checkPdfEngineState,
    getReportPdfEngine,
    downloadReportPdfBlob,
    fetchReportPdf,
    getReportFilename,
} from "./report_utils";

/**
 * Global handler for ir.actions.report that opens a PDF print preview.
 *
 * Registered on the official Odoo extension point:
 * registry.category("ir.actions.report handlers")
 */
async function directPrintReportHandler(action, options, env) {
    // Let IoT handle reports configured with physical printers.
    if (action.device_ids?.length) {
        return false;
    }

    // Odoo 20: PDF reports are "qweb-pdf" or "qweb-pdf-<engine>"
    if (!action.report_type?.startsWith("qweb-pdf")) {
        return false;
    }

    // Plugins must be taken before the first await (handler runs in the action scope)
    const dialog = usePlugin(DialogPlugin);
    const orm = usePlugin(ORM);
    const ui = usePlugin(UIPlugin);

    const downloadContext = { ...user.context };
    if (action.context) {
        Object.assign(downloadContext, action.context);
    }

    const enabledPromise =
        action.direct_print_enabled !== undefined
            ? Promise.resolve(action.direct_print_enabled)
            : orm.call("ir.actions.report", "is_direct_print_enabled", []);

    const [directPrintEnabled, pdfEngineStatus] = await Promise.all([
        enabledPromise,
        checkPdfEngineState(getReportPdfEngine(action.report_type)),
    ]);

    if (!directPrintEnabled) {
        return false;
    }

    if (!["upgrade", "ok"].includes(pdfEngineStatus)) {
        return false;
    }

    ui.block();
    let previewUrl;
    let pdfBlob;
    let pdfFilename;
    try {
        ({ blob: pdfBlob, filename: pdfFilename } = await fetchReportPdf(action, downloadContext));
        previewUrl = URL.createObjectURL(pdfBlob);
    } catch {
        return false;
    } finally {
        ui.unblock();
    }

    const filename = pdfFilename || getReportFilename(action);

    await new Promise((resolve) => {
        dialog.add(
            DirectPrintPreviewDialog,
            {
                action,
                previewUrl,
                previewMode: "pdf",
                defaultPrinter: action.default_printer,
                userContext: downloadContext,
                autoPrint: true,
                downloadPdf: () => downloadReportPdfBlob(pdfBlob, filename),
            },
            { onClose: resolve }
        );
    });

    options.onClose?.();
    return true;
}

registry
    .category("ir.actions.report handlers")
    .add("direct_print_report_handler", directPrintReportHandler, { sequence: 50 });
