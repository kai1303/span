import { createContext, type ReactNode } from 'react'
import type { AgentTool } from './response'

export type PresentTool = (tool: AgentTool) => { title?: string; content: ReactNode } | undefined

export const ToolPresentation = createContext<PresentTool | undefined>(undefined)
