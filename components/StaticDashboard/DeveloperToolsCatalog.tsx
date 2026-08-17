"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type CsvData = {
  headers: string[];
  rows: string[][];
};

function parseCsv(source: string): CsvData {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (character === '"') {
      if (quoted && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      record.push(field);
      field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      record.push(field);
      if (record.some((value) => value.length > 0)) records.push(record);
      record = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  const [headers = [], ...rows] = records;
  return { headers, rows };
}

function displayValue(value: string) {
  return value.trim() || "—";
}

export default function DeveloperToolsCatalog() {
  const [data, setData] = useState<CsvData>({ headers: [], rows: [] });
  const [query, setQuery] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;

    fetch("/dev-tooling-list.csv")
      .then((response) => {
        if (!response.ok) throw new Error("Unable to load catalog");
        return response.text();
      })
      .then((source) => {
        if (active) setData(parseCsv(source.replace(/^\uFEFF/, "")));
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) return data.rows;
    return data.rows.filter((row) =>
      row.some((value) => value.toLocaleLowerCase().includes(normalizedQuery))
    );
  }, [data.rows, query]);

  return (
    <Card>
      <CardHeader className="border-b pb-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle>Ethereum Developer Tools & Repositories</CardTitle>
            <CardDescription>
              {data.rows.length.toLocaleString()} projects · {data.headers.length} data columns
            </CardDescription>
          </div>
          <label className="relative block w-full sm:max-w-xs">
            <span className="sr-only">Search all catalog columns</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search all columns…"
              className="h-10 w-full rounded-lg border bg-background pl-9 pr-3 text-sm outline-none transition-shadow placeholder:text-muted-foreground focus:ring-2 focus:ring-ring/30"
            />
          </label>
        </div>
      </CardHeader>
      <CardContent className="pb-6">
        <div className="h-[600px] overflow-auto rounded-lg border">
          <Table className="w-max min-w-full text-xs">
            <TableHeader className="sticky top-0 z-30 bg-background shadow-sm">
              <TableRow>
                <TableHead className="sticky left-0 z-40 w-16 min-w-16 bg-background text-right">#</TableHead>
                {data.headers.map((header, columnIndex) => (
                  <TableHead
                    key={`${header}-${columnIndex}`}
                    className={
                      columnIndex === 0
                        ? "sticky left-16 z-40 min-w-64 bg-background"
                        : "min-w-40 max-w-80 whitespace-normal"
                    }
                  >
                    {header}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRows.map((row, rowIndex) => {
                const originalIndex = data.rows.indexOf(row) + 1;
                return (
                  <TableRow key={`${originalIndex}-${row[0] ?? rowIndex}`}>
                    <TableCell className="sticky left-0 z-20 bg-card text-right font-mono text-muted-foreground">
                      {originalIndex}
                    </TableCell>
                    {data.headers.map((header, columnIndex) => {
                      const value = row[columnIndex] ?? "";
                      const isUrl = header === "GitHub URL" && /^https?:\/\//.test(value);
                      return (
                        <TableCell
                          key={`${columnIndex}-${header}`}
                          className={
                            columnIndex === 0
                              ? "sticky left-16 z-20 max-w-64 bg-card whitespace-normal font-medium"
                              : "max-w-80 whitespace-normal break-words align-top"
                          }
                        >
                          {isUrl ? (
                            <a
                              href={value}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                            >
                              {value}
                              <ExternalLink className="size-3 shrink-0" />
                            </a>
                          ) : (
                            <span className={!value.trim() ? "text-muted-foreground" : undefined}>
                              {displayValue(value)}
                            </span>
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })}
              {!error && data.rows.length === 0 && (
                <TableRow><TableCell className="h-28 text-center text-muted-foreground">Loading catalog…</TableCell></TableRow>
              )}
              {error && (
                <TableRow><TableCell className="h-28 text-center text-destructive">The catalog could not be loaded.</TableCell></TableRow>
              )}
              {!error && data.rows.length > 0 && filteredRows.length === 0 && (
                <TableRow><TableCell colSpan={data.headers.length + 1} className="h-28 text-center text-muted-foreground">No matching tools found.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
