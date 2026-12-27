const palette = ['#969aff', '#65c2ad', '#e6ac68', '#77b4eb', '#d996c8']
export const color = (index: number) => palette[index % palette.length]
export const number = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
export type Slice = { label: string; value: number; color?: string }
export type Point = { label: string; value: number }
export type Props = { label: string; unit?: string }
export const blank = <div className="hm-empty">No data for this period</div>
