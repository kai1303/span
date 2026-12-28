import type { ReactNode } from 'react'
import './data-table.css'

type Props = { label: string; columns: readonly string[]; matrix?: boolean; children: ReactNode }
export function DataTable({ label, columns, children, matrix }: Props) {
  return (
    <table className="ds-table" data-matrix={matrix || undefined} aria-label={label}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th scope="col" key={column}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}
