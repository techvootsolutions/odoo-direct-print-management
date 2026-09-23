/** @odoo-module **/

import { registry } from "@web/core/registry";
import { download } from "@web/core/network/download";
import { DirectPrintPreviewDialog } from "./direct_print_preview_dialog";
import {
    downloadAccountReportPdf,
    fetchAccountReportPdf,
    getAccountReportTitle,
} from "./account_report_utils";
import { checkWkhtmltopdf } from "./report_utils";

/**
 * Standard Odoo 17 account report download execution (fallback).
 */
async function fallbackAccountReportDownload({ env, action }) {
    env.services.ui.block();

    const url = "/account_reports";
    const data = action.data;

    try {
        await download({ url, data });
        env.services.action.doAction({ type: "ir.actions.act_window_close" });
    } catch (e) {
        if (e.exceptionName === "AccountReportFileDownloadException") {
            const reportOptions = JSON.parse(data.options);
            const reportAction = await env.services.orm.call(
                "account.report",
                "open_account_report_file_download_error_wizard",
                [reportOptions.report_id, e.data.arguments[0], e.data.arguments[1]]
            );
            env.services.action.doAction(reportAction);
        } else {
            throw e;
        }
    } finally {
        env.services.ui.unblock();
    }
}

/**
 * Replace the default account report download handler for PDF exports when direct
 * print preview is enabled. Non-PDF exports and failures fall back to Odoo's handler.
 */
async function directPrintAccountReportDownload({ env, action, options }) {
    const { data } = action;

    if (!data || data.file_generator !== "export_to_pdf") {
        return fallbackAccountReportDownload({ env, action, options });
    }

    const enabledPromise =
        action.direct_print_enabled !== undefined
            ? Promise.resolve(action.direct_print_enabled)
            : env.services.orm.call("ir.actions.report", "is_direct_print_enabled", []);

    const [directPrintEnabled, wkhtmlStatus] = await Promise.all([
        enabledPromise,
        checkWkhtmltopdf(),
    ]);

    if (!directPrintEnabled || !["upgrade", "ok"].includes(wkhtmlStatus)) {
        return fallbackAccountReportDownload({ env, action, options });
    }

    env.services.ui.block();
    let previewUrl;
    try {
        const { blob } = await fetchAccountReportPdf(data);
        previewUrl = URL.createObjectURL(blob);
    } catch {
        return fallbackAccountReportDownload({ env, action, options });
    } finally {
        env.services.ui.unblock();
    }

    const title = getAccountReportTitle(action);

    await new Promise((resolve) => {
        env.services.dialog.add(
            DirectPrintPreviewDialog,
            {
                action: { display_name: title, name: title },
                previewUrl,
                previewMode: "pdf",
                title,
                defaultPrinter: action.default_printer,
                userContext: env.services.user?.context || {},
                autoPrint: true,
                downloadPdf: () => downloadAccountReportPdf(data),
            },
            { onClose: resolve }
        );
    });

    options?.onClose?.();
}

registry
    .category("action_handlers")
    .add("ir_actions_account_report_download", directPrintAccountReportDownload, {
        force: true,
    });

