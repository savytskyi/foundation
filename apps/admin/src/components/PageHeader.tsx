import { useEffect } from 'react';
import { APP_NAME } from '../branding';

type PageHeaderProps = {
  eyebrow: string;
  title: string;
  description: string;
  /** Set this when `title` contains personal data: the browser keeps page titles in its history. */
  documentTitle?: string;
};

export function PageHeader({ eyebrow, title, description, documentTitle = title }: PageHeaderProps) {
  useEffect(() => {
    document.title = `${documentTitle} · ${APP_NAME}`;

    return () => {
      document.title = APP_NAME;
    };
  }, [documentTitle]);

  return (
    <div className="page-header">
      <div>
        <div className="page-header__eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
    </div>
  );
}
