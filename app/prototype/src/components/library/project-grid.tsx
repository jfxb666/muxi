import { useEffect, useState } from 'react';
import { Clapperboard, FolderOpen } from 'lucide-react';
import { desktop, type ProjectSummary } from '../../desktop/bridge';
import { Badge, Button, Card, EmptyState } from '../lumen/ui';

function ProjectCover({ project }: { project: ProjectSummary }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setUrl('');
    setFailed(false);
    void (async () => {
      try {
        const listed = await desktop?.listEpisodes(project.sourceDir, { adopt: false });
        const first = listed?.ok ? listed.episodes[0] : undefined;
        const media = first ? await desktop?.mediaUrl(first.path) : undefined;
        if (!alive) return;
        if (media?.ok && media.url) setUrl(media.url);
        else setFailed(true);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => { alive = false; };
  }, [project.sourceDir]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-t-lg border-b border-paper-muted bg-monitor text-monitor">
      {url ? (
        <video
          src={url}
          muted
          playsInline
          preload="metadata"
          className="h-full w-full object-cover"
          onLoadedMetadata={(event) => { event.currentTarget.currentTime = 0.2; }}
          onError={() => { setUrl(''); setFailed(true); }}
          aria-label={`${project.title}真实首帧`}
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-monitor-muted">
          <Clapperboard size={28} strokeWidth={1.75} aria-hidden="true" />
          <span className="text-caption">{failed ? '首帧不可用' : '正在读取首帧'}</span>
        </div>
      )}
    </div>
  );
}

export interface ProjectGridProps {
  projects: ProjectSummary[];
  currentId: string | null;
  loading: boolean;
  error: string;
  searched: boolean;
  onOpen(project: ProjectSummary): void;
  onRetry(): void;
}

export function ProjectGrid({ projects, currentId, loading, error, searched, onOpen, onRetry }: ProjectGridProps) {
  if (loading) {
    return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="正在加载工程">{[0, 1, 2].map((item) => <div key={item} className="h-72 animate-pulse rounded-lg bg-paper-soft" />)}</div>;
  }
  if (error) {
    return <EmptyState role="alert" icon={<FolderOpen size={36} strokeWidth={1.75} />} title="工程库读取失败" description={error} action={<Button onClick={onRetry}>重试</Button>} />;
  }
  if (projects.length === 0) {
    return <EmptyState icon={<FolderOpen size={36} strokeWidth={1.75} />} title={searched ? '没有匹配的工程' : '还没有工程'} description={searched ? '换个剧名或素材路径试试。' : '新建工程并选择真实素材目录，即可开始扫描。'} />;
  }
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {projects.map((project) => (
        <Card key={project.id} data-testid="project-row" data-project-id={project.id} aria-label={project.title} data-resume={project.id === currentId} className="overflow-hidden shadow-none transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-sm">
          <ProjectCover project={project} />
          <div className="flex flex-col gap-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate font-title text-title-sm text-ink">{project.title}</h2>
                <p className="mt-1 truncate text-micro text-ink-muted" title={project.sourceDir}>{project.sourceDir}</p>
              </div>
              {project.id === currentId ? <Badge variant="info">当前工程</Badge> : null}
            </div>
            <div className="flex items-center justify-between gap-3 text-caption text-ink-muted">
              <span>画布 <span className="lumen-numeric">{project.canvas ? `${project.canvas.width}×${project.canvas.height}` : '—'}</span></span>
              <span>{project.lastOpenedAt ? `打开于 ${project.lastOpenedAt.slice(0, 10)}` : '尚未打开'}</span>
            </div>
            <Button className="w-full" onClick={() => onOpen(project)}>继续选片</Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
