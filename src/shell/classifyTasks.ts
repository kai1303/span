import { askSnapshot } from './askSnapshot.ts'
import type { Classifier } from '../domains/insights/classification.ts'

export const taskClassifier: (endpoint: string) => Classifier = askSnapshot
