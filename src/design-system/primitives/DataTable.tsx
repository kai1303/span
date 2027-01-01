import type { ReactNode } from 'react'
import './data-table.css'

// Published tables may already contain their own header and body sections.
type Props = { label: string; children: ReactNode } & (
  | { columns: readonly string[]; matrix?: boolean }
  | { columns: null; matrix: true }
)
export function DataTable({ label, columns, children, matrix }: Props) {
  return (
    <table className="ds-table" data-matrix={matrix || undefined} aria-label={label}>
      {columns ? (
        <>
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
        </>
      ) : (
        children
      )}
    </table>
  )
}
