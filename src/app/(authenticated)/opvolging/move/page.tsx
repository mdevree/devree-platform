"use client";
import { useEffect } from "react";
import Link from "next/link";
import { legacyMove } from "@/lib/office/hub";
export default function PreviousMoveLink() {
  useEffect(() => {
    window.location.replace(legacyMove(window.location.hash));
  }, []);
  return <Link href="/opvolging">Naar Opvolging</Link>;
}
