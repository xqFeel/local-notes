import clsx from 'clsx'
import { Skeleton } from '../atoms/Skeleton'

export interface DocumentSkeletonProps {
  label?: string
  className?: string
}

/** Document-shaped loading placeholder shared by reader and editor routes. */
export function DocumentSkeleton({
  label = '正在加载文档…',
  className,
}: DocumentSkeletonProps) {
  return (
    <div
      className={clsx('ui-document-skeleton', className)}
      role="status"
      aria-label={label}
    >
      <div className="ui-document-skeleton-hero">
        <Skeleton width={68} height={16} radius="var(--radius-pill)" />
        <Skeleton width="44%" height={32} radius="var(--radius-md)" />
        <div className="ui-document-skeleton-meta">
          <Skeleton width={72} height={22} radius="var(--radius-pill)" />
          <Skeleton width={92} height={22} radius="var(--radius-pill)" />
          <Skeleton width={56} height={22} radius="var(--radius-pill)" />
        </div>
      </div>

      <div className="ui-document-skeleton-article">
        <section className="ui-document-skeleton-section">
          <Skeleton width="32%" height={20} radius="var(--radius-sm)" />
          <Skeleton width="100%" height={12} radius="var(--radius-xs)" />
          <Skeleton width="96%" height={12} radius="var(--radius-xs)" />
          <Skeleton width="88%" height={12} radius="var(--radius-xs)" />
          <Skeleton width="62%" height={12} radius="var(--radius-xs)" />
        </section>

        <div className="ui-document-skeleton-block">
          <div className="ui-document-skeleton-block-head">
            <Skeleton width={54} height={10} radius="var(--radius-pill)" />
            <Skeleton width={44} height={10} radius="var(--radius-pill)" />
          </div>
          <Skeleton width="38%" height={11} radius="var(--radius-xs)" />
          <Skeleton width="68%" height={11} radius="var(--radius-xs)" />
          <Skeleton width="52%" height={11} radius="var(--radius-xs)" />
          <Skeleton width="78%" height={11} radius="var(--radius-xs)" />
        </div>

        <section className="ui-document-skeleton-section">
          <Skeleton width="28%" height={20} radius="var(--radius-sm)" />
          <Skeleton width="100%" height={12} radius="var(--radius-xs)" />
          <Skeleton width="92%" height={12} radius="var(--radius-xs)" />
          <Skeleton width="74%" height={12} radius="var(--radius-xs)" />
        </section>
      </div>
    </div>
  )
}
