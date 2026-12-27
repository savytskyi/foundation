import type { BillingInvoice } from '../../api/types';
import { EmptyState } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/format';

function formatInvoiceTitle(invoice: BillingInvoice) {
  return `Invoice ${invoice.number ?? invoice.id}`;
}

function formatInvoiceStatus(status: string | null) {
  if (!status) {
    return 'Pending';
  }

  return status
    .split('_')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ');
}

function getInvoiceAction(invoice: BillingInvoice) {
  if (invoice.invoicePdfUrl) {
    return {
      href: invoice.invoicePdfUrl,
      label: 'Download PDF',
    };
  }

  if (invoice.hostedInvoiceUrl) {
    return {
      href: invoice.hostedInvoiceUrl,
      label: 'Open invoice',
    };
  }

  return null;
}

type InvoicesCardProps = {
  invoices: BillingInvoice[];
};

export function InvoicesCard({ invoices }: InvoicesCardProps) {
  return (
    <>

      {invoices.length > 0 ? (
        <div className="stack-list">
          {invoices.map((invoice) => {
            const action = getInvoiceAction(invoice);

            return (
              <div key={invoice.id} className="list-item list-item-stretch">
                <div>
                  <strong>{formatInvoiceTitle(invoice)}</strong>
                  <p>
                    {formatCurrency(invoice.totalCents, invoice.currency)} • {formatInvoiceStatus(invoice.status)} • {formatDate(invoice.createdAt)}
                  </p>
                </div>

                {action ? (
                  <a className="ghost-button" href={action.href} target="_blank" rel="noreferrer">
                    {action.label}
                  </a>
                ) : (
                  <span>Download unavailable</span>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No invoices yet"
          description="Invoices appear here after your first bill."
        />
      )}
    </>
  );
}
