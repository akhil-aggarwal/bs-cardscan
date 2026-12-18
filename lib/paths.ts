"use client";
import { collection, doc } from "firebase/firestore";
import { db } from "./firebase";

// Where the signed-in person's data lives.
// You (the owner): the same top-level collections as always (leads, settings, photos, logs) — nothing moves.
// An invited friend: users/{uid}/leads, users/{uid}/settings, … — kept completely apart.
let base: string[] = [];
let ready = false;
export function setDataOwner(uid: string | null) { base = uid ? ["users", uid] : []; ready = true; }
export function clearDataOwner() { base = []; ready = false; }
export const dataReady = () => ready;
export const col = (name: string) => collection(db, [...base, name].join("/"));
export const docIn = (name: string, id: string) => doc(db, [...base, name, id].join("/"));
