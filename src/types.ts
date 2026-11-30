export type ComponentType = string;

export type ContainerSizeMode = 'fixed' | 'hug' | 'fill';
export type ContainerSizeAxis = 'width' | 'height';

export type PropertyControl = 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'json';

export type DesignTokenKind = 'color' | 'font-size' | 'spacing' | 'radius' | 'dimension' | 'border-width' | 'line-height';

export interface DesignToken {
  name: string;
  value: string;
  kind: DesignTokenKind;
  scope: string;
}

export interface PropertyOption {
  label: string;
  value: string | number;
}

export interface PropertySchema {
  key: string;
  label: string;
  control: PropertyControl;
  description?: string;
  group?: string;
  options?: PropertyOption[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  help?: string;
  target?: 'props' | 'content';
  tokenKind?: DesignTokenKind;
  allowGradient?: boolean;
}

export interface ComponentDefinition {
  type: ComponentType;
  name: string;
  englishName: string;
  category: string;
  description: string;
  keywords: string[];
  docsPath: string;
  defaultProps: Record<string, unknown>;
  defaultContent?: string;
  properties: PropertySchema[];
  previewMode?: 'live' | 'configured';
}

export interface CanvasNode {
  id: string;
  type: ComponentType;
  props: Record<string, any>;
  content?: string;
  children?: CanvasNode[];
  actions?: Record<string, { type: 'open-panel'; targetId: string }>;
  layoutRole?: 'spacer';
  styleId?: string;
  styleFrame?: 'uploader-form';
  // Layer appearance is independent of the component's public API and variants.
  layout?: ComponentLayout;
  // Editor-only seed provenance. Kept in design JSON/undo, never sent as runtime props.
  styleState?: {
    seeds: Record<string, { original?: unknown; applied?: unknown; edited?: boolean }>;
    content?: { original?: string; applied?: string };
    children?: { original?: CanvasNode[]; applied?: CanvasNode[] };
  };
  extensions?: ContainerExtensions;
}

export interface ComponentLayout {
  fill?: string;
  borderRadius?: string | number;
  paddingTop?: string | number;
  paddingRight?: string | number;
  paddingBottom?: string | number;
  paddingLeft?: string | number;
  marginTop?: string | number;
  marginRight?: string | number;
  marginBottom?: string | number;
  marginLeft?: string | number;
}

export type ContainerExtensionKind = 'pull-refresh' | 'list' | 'lazyload' | 'sticky';
export interface ContainerExtension { enabled: boolean; props: Record<string, any> }
export type ContainerExtensions = Partial<Record<ContainerExtensionKind, ContainerExtension>>;

export type SkillRecipeId = 'list' | 'detail' | 'form';
export type PageBuildState = 'ready' | 'loading' | 'empty' | 'error' | 'disabled' | 'submitting';

export interface PageBuildRequest {
  prompt: string;
  inputMode?: 'requirements' | 'image';
  imageAction?: 'recreate' | 'beautify';
  model?: string;
  attachments?: BuildAttachment[];
}

export interface BuildAttachment {
  id: string;
  name: string;
  kind: 'image' | 'code';
  mimeType: string;
  size: number;
  content: string;
}

export interface PageBuildReport {
  interactions?: { sourceId: string; source: string; event: string; targetId: string; target: string }[];
  attachments?: Pick<BuildAttachment, 'name' | 'kind' | 'size'>[];
  generation?: { mode: 'ai'; inputMode?: 'requirements' | 'image'; imageAction?: 'recreate' | 'beautify'; requestedModel: string; actualModel: string; usage?: Record<string, unknown>; connection?: 'direct'; fallback?: { sourceModel: string; targetModel: string; reason: string } };
  skill: string;
  version: string;
  fingerprint: string;
  sourceFiles: string[];
  recipeId: SkillRecipeId;
  recipeTitle: string;
  state: PageBuildState;
  prompt: string;
  rules: string[];
  warnings: string[];
  elements: { element: string; component: string; variant: string; props: string[] }[];
  coverage: { covered: number; total: number; percent: number };
}

export interface AiModel {
  id: string;
  family: string;
  vendor?: string;
  label?: string;
  supportsImages?: boolean;
  displayName?: string;
  connection?: 'direct';
}

export interface GeneratedPage {
  title: string;
  summary: string;
  nodes: CanvasNode[];
  report?: PageBuildReport;
  artboards?: CanvasArtboard[];
}

export interface CanvasArtboard {
  id: string;
  title: string;
  nodes: CanvasNode[];
  report?: PageBuildReport;
  source?: DesignSource;
  background?: PageBackground;
  systemBars?: PageSystemBars;
}

// Simulator-only chrome. Missing settings mean hidden, including older designs.
export interface PageSystemBars {
  showStatusBar?: boolean;
  showHomeIndicator?: boolean;
}

export interface PageBackground {
  fill?: string;
  // Preserve built-in themes when opening an older Background layer.
  theme?: string;
}

// Original inputs are document data, not account/session state. Old documents
// need no migration; absent sources are reported honestly during handoff.
export interface DesignSource {
  inputMode: 'requirements' | 'image';
  prompt: string;
  attachments: BuildAttachment[];
  initialNodes?: CanvasNode[];
}

export interface SavedDesign {
  version: 1;
  title: string;
  updatedAt: string;
  nodes: CanvasNode[];
  report?: PageBuildReport;
  artboards?: CanvasArtboard[];
  activeArtboardId?: string;
  background?: PageBackground;
  systemBars?: PageSystemBars;
}
