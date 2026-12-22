import { jsPDF } from 'jspdf';
import { BRAND } from '../config/brand';
import { formatDateIndia, formatINR } from './indiaFormat';
import type { CrmInvoiceRecord, CrmQuoteRecord } from '../types/crm';
import type { CompanyRecord } from '../types/vakya';

function drawPdfHeader(pdf: jsPDF, company: CompanyRecord, docTitle: string, docNumber: string, metaLine: string) {
  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, 595, 76, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text(company.name, 40, 34);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(`${BRAND.PRODUCT_NAME} ${BRAND.DEVELOPER_BYLINE} · ${company.gstNumber ? `GSTIN: ${company.gstNumber}` : 'India Business Workspace'}`, 40, 52);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.text(docTitle, 555, 34, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(`${docNumber} · ${metaLine}`, 555, 52, { align: 'right' });
}

function drawLineItemsTable(
  pdf: jsPDF,
  startY: number,
  isInterState: boolean,
  lines: CrmQuoteRecord['lineItems']
): number {
  let y = startY;
  pdf.setFillColor(241, 245, 249);
  pdf.rect(40, y, 515, 22, 'F');
  pdf.setTextColor(30, 41, 59);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.text('Item / SKU', 48, y + 14);
  pdf.text('Qty', 250, y + 14, { align: 'right' });
  pdf.text('Rate', 310, y + 14, { align: 'right' });
  pdf.text('Disc%', 355, y + 14, { align: 'right' });
  pdf.text('Taxable', 425, y + 14, { align: 'right' });
  pdf.text(isInterState ? 'IGST' : 'CGST+SGST', 490, y + 14, { align: 'right' });
  pdf.text('Total', 548, y + 14, { align: 'right' });
  y += 28;

  pdf.setFont('helvetica', 'normal');
  for (const line of lines) {
    if (y > 680) {
      pdf.addPage();
      y = 50;
    }
    const taxAmt = isInterState ? line.igstInr : line.cgstInr + line.sgstInr;
    pdf.setTextColor(15, 23, 42);
    pdf.text(`${line.name} (${line.sku})`.slice(0, 38), 48, y + 10);
    pdf.text(`${line.qty} ${line.unit}`, 250, y + 10, { align: 'right' });
    pdf.text(formatINR(line.unitPriceInr), 310, y + 10, { align: 'right' });
    pdf.text(`${line.discountPct}%`, 355, y + 10, { align: 'right' });
    pdf.text(formatINR(line.taxableInr), 425, y + 10, { align: 'right' });
    pdf.text(`${formatINR(taxAmt)} (${line.gstRatePct}%)`, 490, y + 10, { align: 'right' });
    pdf.setFont('helvetica', 'bold');
    pdf.text(formatINR(line.lineTotalInr), 548, y + 10, { align: 'right' });
    pdf.setFont('helvetica', 'normal');
    pdf.setDrawColor(226, 232, 240);
    pdf.line(40, y + 16, 555, y + 16);
    y += 22;
  }
  return y + 10;
}

export function downloadQuotePdf(company: CompanyRecord, quote: CrmQuoteRecord) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  drawPdfHeader(pdf, company, 'QUOTATION', `${quote.quoteNumber} (v${quote.version})`, `Valid until ${formatDateIndia(quote.validUntil)}`);

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text(`Prepared For: ${quote.accountName || quote.contactName || 'Customer'}`, 40, 106);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(`Supplier State: ${quote.supplierState}  |  Place of Supply: ${quote.placeOfSupplyState} (${quote.isInterState ? 'Inter-State · IGST' : 'Intra-State · CGST + SGST'})`, 40, 122);
  pdf.text(`Status: ${quote.status}${quote.requiresDiscountApproval ? ` · Discount Approval: ${quote.discountApprovalStatus}` : ''}`, 40, 136);

  const afterTableY = drawLineItemsTable(pdf, 156, quote.isInterState, quote.lineItems);

  pdf.setFontSize(9.5);
  const rx = 430;
  pdf.text('Subtotal:', rx, afterTableY);
  pdf.text(formatINR(quote.subtotalInr), 548, afterTableY, { align: 'right' });
  pdf.text('Discount:', rx, afterTableY + 16);
  pdf.text(`- ${formatINR(quote.discountTotalInr)}`, 548, afterTableY + 16, { align: 'right' });
  pdf.text('Taxable Amount:', rx, afterTableY + 32);
  pdf.text(formatINR(quote.taxableTotalInr), 548, afterTableY + 32, { align: 'right' });

  let ty = afterTableY + 48;
  if (quote.isInterState) {
    pdf.text('IGST:', rx, ty);
    pdf.text(formatINR(quote.igstTotalInr), 548, ty, { align: 'right' });
    ty += 16;
  } else {
    pdf.text('CGST:', rx, ty);
    pdf.text(formatINR(quote.cgstTotalInr), 548, ty, { align: 'right' });
    ty += 16;
    pdf.text('SGST:', rx, ty);
    pdf.text(formatINR(quote.sgstTotalInr), 548, ty, { align: 'right' });
    ty += 16;
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text('Grand Total:', rx, ty + 6);
  pdf.text(formatINR(quote.grandTotalInr), 548, ty + 6, { align: 'right' });

  if (quote.terms) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text('Terms & Conditions', 40, Math.max(ty + 40, afterTableY + 12));
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.text(pdf.splitTextToSize(quote.terms, 360), 40, Math.max(ty + 54, afterTableY + 26));
  }

  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(`Generated by ${BRAND.PRODUCT_NAME} ${BRAND.DEVELOPER_BYLINE}`, 40, 810);
  pdf.save(`${quote.quoteNumber}_v${quote.version}.pdf`);
}

export function downloadInvoicePdf(company: CompanyRecord, inv: CrmInvoiceRecord) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  drawPdfHeader(pdf, company, 'TAX INVOICE (BASIC)', inv.invoiceNumber, `Due ${formatDateIndia(inv.dueDate)}`);

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text(`Bill To: ${inv.accountName || 'Customer'}${inv.gstNumber ? ` · GSTIN: ${inv.gstNumber}` : ''}`, 40, 106);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(`Invoice Date: ${formatDateIndia(inv.invoiceDate)}  |  Status: ${inv.paymentStatus}  |  Place of Supply: ${inv.placeOfSupplyState} (${inv.isInterState ? 'IGST' : 'CGST + SGST'})`, 40, 122);

  const afterTableY = drawLineItemsTable(pdf, 146, inv.isInterState, inv.lineItems);

  pdf.setFontSize(9.5);
  const rx = 420;
  pdf.text('Taxable Value:', rx, afterTableY);
  pdf.text(formatINR(inv.taxableTotalInr), 548, afterTableY, { align: 'right' });
  let ty = afterTableY + 16;
  if (inv.isInterState) {
    pdf.text('IGST:', rx, ty);
    pdf.text(formatINR(inv.igstTotalInr), 548, ty, { align: 'right' });
    ty += 16;
  } else {
    pdf.text('CGST:', rx, ty);
    pdf.text(formatINR(inv.cgstTotalInr), 548, ty, { align: 'right' });
    ty += 16;
    pdf.text('SGST:', rx, ty);
    pdf.text(formatINR(inv.sgstTotalInr), 548, ty, { align: 'right' });
    ty += 16;
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('Grand Total:', rx, ty + 4);
  pdf.text(formatINR(inv.grandTotalInr), 548, ty + 4, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.text('Paid:', rx, ty + 20);
  pdf.text(formatINR(inv.paidAmountInr), 548, ty + 20, { align: 'right' });
  pdf.setFont('helvetica', 'bold');
  pdf.text('Balance Due:', rx, ty + 36);
  pdf.text(formatINR(inv.balanceDueInr), 548, ty + 36, { align: 'right' });

  pdf.setFillColor(254, 243, 199);
  pdf.rect(40, 755, 515, 32, 'F');
  pdf.setTextColor(146, 64, 14);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.2);
  pdf.text('Notice: Statutory e-invoicing (IRN/QR) and e-way bill filing are not included in this basic CRM invoice module.', 50, 774);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(`Generated by ${BRAND.PRODUCT_NAME} ${BRAND.DEVELOPER_BYLINE}`, 40, 810);
  pdf.save(`${inv.invoiceNumber}.pdf`);
}
