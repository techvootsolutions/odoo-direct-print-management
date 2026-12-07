import { usePlugin, useScope } from "@odoo/owl";
import { DialogPlugin } from "@web/core/dialog/dialog_plugin";
import { ORM } from "@web/core/orm_plugin";
import { registry } from "@web/core/registry";
import { UIPlugin } from "@web/core/ui/ui_plugin";
import { user } from "@web/core/user";
import { DirectPrintPreviewDialog } from "./direct_print_preview_dialog";
import {
    downloadAccountReportPdf,
    fetchAccountReportPdf,
    getAccountReportTitle,
} from "./account_report_utils";
import { checkPdfEngineState } from "./report_utils";

const actionHandlers = registry.category("action_handlers");
const defaultAccountReportDownload = actionHandlers.get("ir_actions_account_report_download");

/**
 * Replace the default account report download handler for PDF exports when direct
 * print preview is enabled. Non-PDF exports and failures fall back to Odoo's handler.
 */
async function directPrintAccountReportDownload({ env, action, options }) {
    const { data } = action;

    if (data.file_generator !== "export_to_pdf") {
        return defaultAccountReportDownload({ env, action, options });
    }

    // Plugins must be taken before the first await (handler runs in the action scope);
    // the default handler also uses plugins, so it is called back in the same scope.
    const scope = useScope();
    const dialog = usePlugin(DialogPlugin);
    const orm = usePlugin(ORM);
    const ui = usePlugin(UIPlugin);
    const fallback = () => scope.run(() => defaultAccountReportDownload({ env, action, options }));

    const enabledPromise =
        action.direct_print_enabled !== undefined
            ? Promise.resolve(action.direct_print_enabled)
            : orm.call("ir.actions.report", "is_direct_print_enabled", []);

    const [directPrintEnabled, pdfEngineStatus] = await Promise.all([
        enabledPromise,
        checkPdfEngineState(),
    ]);

    if (!directPrintEnabled || !["upgrade", "ok"].includes(pdfEngineStatus)) {
        return fallback();
    }

    ui.block();
    let previewUrl;
    try {
        const { blob } = await fetchAccountReportPdf(data);
        previewUrl = URL.createObjectURL(blob);
    } catch {
        return fallback();
    } finally {
        ui.unblock();
    }

    const title = getAccountReportTitle(action);

    await new Promise((resolve) => {
        dialog.add(
            DirectPrintPreviewDialog,
            {
                action: { display_name: title, name: title },
                previewUrl,
                previewMode: "pdf",
                title,
                defaultPrinter: action.default_printer,
                userContext: user.context,
                autoPrint: true,
                downloadPdf: () => downloadAccountReportPdf(data),
            },
            { onClose: resolve }
        );
    });

    options?.onClose?.();
}

actionHandlers.add("ir_actions_account_report_download", directPrintAccountReportDownload, {
    force: true,
});
