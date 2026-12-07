import { _t } from "@web/core/l10n/translation";
import { Dialog } from "@web/core/dialog/dialog";
import { NotificationPlugin } from "@web/core/notifications/notification_plugin";
import { ORM } from "@web/core/orm_plugin";
import {
    Component,
    onMounted,
    onWillUnmount,
    proxy,
    signal,
    t,
    usePlugin,
    useProps,
} from "@odoo/owl";
import {
    downloadReportPdf,
    printFromPdfPreviewIframe,
    printFromPreviewIframe,
    printViaClonedWindow,
} from "./report_utils";

export class DirectPrintPreviewDialog extends Component {
    static template = "tv_direct_print_management.DirectPrintPreviewDialog";
    static components = { Dialog };

    props = useProps({
        close: t.function(),
        action: t.object(),
        reportHtmlUrl: t.string().optional(),
        previewUrl: t.string().optional(),
        previewMode: t.string().optional("html"),
        title: t.string().optional(),
        defaultPrinter: t.or([t.object(), t.boolean()]).optional(false),
        userContext: t.object().optional(() => ({})),
        autoPrint: t.boolean().optional(true),
        downloadPdf: t.function().optional(),
    });

    setup() {
        this.iframeRef = signal.ref();
        this.notification = usePlugin(NotificationPlugin);
        this.orm = usePlugin(ORM);
        this.state = proxy({
            isLoading: true,
            defaultPrinter: this.props.defaultPrinter || false,
        });
        this.isPrinting = false;
        this.hasAutoPrinted = false;

        onMounted(() => {
            if (!this.state.defaultPrinter) {
                this._loadDefaultPrinter();
            }
        });

        onWillUnmount(() => {
            if (this.props.previewUrl?.startsWith("blob:")) {
                URL.revokeObjectURL(this.props.previewUrl);
            }
        });
    }

    get previewSrc() {
        return this.props.previewUrl || this.props.reportHtmlUrl;
    }

    get isPdfPreview() {
        return this.props.previewMode === "pdf";
    }

    get dialogTitle() {
        return this.props.title || this.props.action.display_name || this.props.action.name || _t("Print Preview");
    }

    get defaultPrinterLabel() {
        const printer = this.state.defaultPrinter;
        if (!printer) {
            return _t("No default printer configured");
        }
        return printer.printer_name || printer.name;
    }

    async _loadDefaultPrinter() {
        const printer = await this.orm.call("printer.configuration", "get_default_printer", []);
        if (printer) {
            this.state.defaultPrinter = printer;
        }
    }

    async onViewerLoad() {
        this.state.isLoading = false;
        if (!this.props.autoPrint || this.hasAutoPrinted) {
            return;
        }
        this.hasAutoPrinted = true;
        await this.triggerPrint();
    }

    async triggerPrint() {
        if (this.isPrinting) {
            return;
        }
        const iframe = this.iframeRef();
        if (!iframe) {
            return;
        }
        this.isPrinting = true;
        try {
            if (this.isPdfPreview) {
                await printFromPdfPreviewIframe(iframe);
            } else {
                await printFromPreviewIframe(iframe);
            }
        } catch {
            if (this.isPdfPreview) {
                this.notification.add(
                    _t("Could not print. Use Download PDF and print the file manually."),
                    { type: "warning", title: _t("Print") }
                );
            } else {
                try {
                    await printViaClonedWindow(iframe);
                } catch (error) {
                    this.notification.add(
                        error.message ||
                            _t("Could not print. Use Download PDF and print the file manually."),
                        { type: "warning", title: _t("Print") }
                    );
                }
            }
        } finally {
            this.isPrinting = false;
        }
    }

    async onDownload() {
        if (this.props.downloadPdf) {
            await this.props.downloadPdf();
            return;
        }
        await downloadReportPdf(this.props.action, this.props.userContext);
    }

    onClose() {
        this.props.close();
    }
}
