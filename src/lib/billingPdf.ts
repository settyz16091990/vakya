import { jsPDF } from 'jspdf';
import { BRAND } from '../config/brand';
import type { CreditNoteRecord, GstInvoiceRecord } from '../types/billing';
import { formatDateIndia, formatIndianNumber } from './indiaFormat';

function money(val: number): string {
  return `INR ${formatIndianNumber(Math.round(val * 100) / 100)}`;
}

/**
 * Generates and downloads a GST Tax Invoice PDF directly in the browser (no window.open).
 */
export function downloadGstInvoicePdf(invoice: GstInvoiceRecord): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 48;

  // Header band
  doc.setFillColor(15, 41, 74);
  doc.rect(0, 0, pageWidth, 82, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(BRAND.PRODUCT_NAME, 40, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${BRAND.DEVELOPER_BYLINE} · ${invoice.supplierName}`, 40, 56);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('TAX INVOICE', pageWidth - 40, 38, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Invoice No: ${invoice.invoiceNumber}`, pageWidth - 40, 54, { align: 'right' });
  doc.text(`Date: ${formatDateIndia(invoice.issuedAt)}`, pageWidth - 40, 68, { align: 'right' });

  y = 112;
  doc.setTextColor(30, 41, 59);

  // Supplier & Customer blocks
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('SUPPLIER', 40, y);
  doc.text('BILLED TO', 310, y);

  y += 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(invoice.supplierName, 40, y);
  doc.text(invoice.customerName, 310, y);

  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(invoice.supplierAddress || 'India', 40, y);
  doc.text(invoice.customerAddress || 'India', 310, y);

  y += 13;
  doc.text(`State: ${invoice.supplierState || '—'}`, 40, y);
  doc.text(`State: ${invoice.customerState || '—'}`, 310, y);

  y += 13;
  doc.text(`GSTIN: ${invoice.supplierGstNumber || 'Pending configuration'}`, 40, y);
  doc.text(`GSTIN: ${invoice.customerGstNumber || 'Unregistered / Not provided'}`, 310, y);

  y += 13;
  doc.text(`SAC Code: ${invoice.sacCode}`, 40, y);
  doc.text(`Period: ${formatDateIndia(invoice.periodStart)} to ${formatDateIndia(invoice.periodEnd)}`, 310, y);

  // Table Header
  y += 30;
  doc.setFillColor(241, 245, 249);
  doc.rect(40, y - 12, pageWidth - 80, 22, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Description', 48, y + 2);
  doc.text('Qty', 355, y + 2, { align: 'right' });
  doc.text('Unit Price', 445, y + 2, { align: 'right' });
  doc.text('Amount', pageWidth - 48, y + 2, { align: 'right' });

  y += 26;
  doc.setFont('helvetica', 'normal');
  for (const li of invoice.lineItems) {
    doc.text(li.description, 48, y);
    doc.text(String(li.quantity), 355, y, { align: 'right' });
    doc.text(money(li.unitPriceInr), 445, y, { align: 'right' });
    doc.text(money(li.amountInr), pageWidth - 48, y, { align: 'right' });
    y += 18;
  }

  // Divider
  y += 8;
  doc.setDrawColor(203, 213, 225);
  doc.line(40, y, pageWidth - 40, y);
  y += 20;

  // Totals block
  const writeTotalRow = (label: string, val: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 11 : 9);
    doc.text(label, 380, y, { align: 'right' });
    doc.text(val, pageWidth - 48, y, { align: 'right' });
    y += bold ? 20 : 16;
  };

  writeTotalRow('Subtotal', money(invoice.subtotalInr));
  if (invoice.discountInr > 0) {
    writeTotalRow(`Discount${invoice.couponCode ? ` (${invoice.couponCode})` : ''}`, `- ${money(invoice.discountInr)}`);
  }
  writeTotalRow('Taxable Value', money(invoice.taxableAmountInr));

  if (invoice.gst.isIntraState) {
    writeTotalRow(`CGST (${invoice.gst.cgstRatePct}%)`, money(invoice.gst.cgstInr));
    writeTotalRow(`SGST (${invoice.gst.sgstRatePct}%)`, money(invoice.gst.sgstInr));
  } else {
    writeTotalRow(`IGST (${invoice.gst.igstRatePct}%)`, money(invoice.gst.igstInr));
  }

  doc.setDrawColor(15, 41, 74);
  doc.line(310, y - 8, pageWidth - 40, y - 8);
  y += 4;
  writeTotalRow('Grand Total (Paid)', money(invoice.totalAmountInr), true);

  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Payment Reference: ${invoice.paymentId} · Status: ${invoice.status.toUpperCase()}`, 40, y);
  doc.text(`This is a computer-generated GST tax invoice for ${BRAND.PRODUCT_NAME} (${BRAND.DEVELOPER_BYLINE}).`, 40, y + 14);
  doc.text(`${BRAND.COPYRIGHT} · Support: ${BRAND.SUPPORT_EMAIL}`, 40, 795);

  doc.save(`${invoice.invoiceNumber.replace(/[/\\]/g, '_')}.pdf`);
}

/**
 * Generates and downloads a GST Credit Note PDF directly in the browser (no window.open).
 */
export function downloadCreditNotePdf(cn: CreditNoteRecord): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 48;

  doc.setFillColor(127, 29, 29);
  doc.rect(0, 0, pageWidth, 82, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(BRAND.PRODUCT_NAME, 40, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${BRAND.DEVELOPER_BYLINE} · ${cn.supplierName}`, 40, 56);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('CREDIT NOTE', pageWidth - 40, 38, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Credit Note No: ${cn.creditNoteNumber}`, pageWidth - 40, 54, { align: 'right' });
  doc.text(`Date: ${formatDateIndia(cn.issuedAt)}`, pageWidth - 40, 68, { align: 'right' });

  y = 116;
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Issued Against Invoice:', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.text(cn.invoiceNumber, 165, y);

  y += 18;
  doc.setFont('helvetica', 'bold');
  doc.text('Supplier:', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`${cn.supplierName} (${cn.supplierState}) · GSTIN: ${cn.supplierGstNumber || '—'}`, 165, y);

  y += 18;
  doc.setFont('helvetica', 'bold');
  doc.text('Customer:', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`${cn.customerName} (${cn.customerState}) · GSTIN: ${cn.customerGstNumber || 'Unregistered'}`, 165, y);

  y += 18;
  doc.setFont('helvetica', 'bold');
  doc.text('Reason:', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.text(cn.reason, 165, y);

  y += 32;
  doc.setDrawColor(203, 213, 225);
  doc.line(40, y, pageWidth - 40, y);
  y += 24;

  const writeRow = (label: string, val: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 11 : 9.5);
    doc.text(label, 380, y, { align: 'right' });
    doc.text(val, pageWidth - 48, y, { align: 'right' });
    y += bold ? 20 : 17;
  };

  writeRow('Taxable Refund Amount', money(cn.taxableRefundInr));
  if (cn.gst.isIntraState) {
    writeRow(`CGST (${cn.gst.cgstRatePct}%)`, money(cn.gst.cgstInr));
    writeRow(`SGST (${cn.gst.sgstRatePct}%)`, money(cn.gst.sgstInr));
  } else {
    writeRow(`IGST (${cn.gst.igstRatePct}%)`, money(cn.gst.igstInr));
  }
  doc.setDrawColor(127, 29, 29);
  doc.line(310, y - 8, pageWidth - 40, y - 8);
  y += 4;
  writeRow('Total Credit Note Amount', money(cn.totalRefundInr), true);

  y += 18;
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Refund Ref: ${cn.razorpayRefundId || cn.paymentId}`, 40, y);
  doc.text(`${BRAND.PRODUCT_NAME} (${BRAND.DEVELOPER_BYLINE}) · ${BRAND.COPYRIGHT}`, 40, 795);

  doc.save(`${cn.creditNoteNumber.replace(/[/\\]/g, '_')}.pdf`);
}
