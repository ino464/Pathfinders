/* global process */
import "server-only";
import { cookies } from "next/headers";
import { createClient } from "./supabase-server";
import { createAdminClient } from "./supabase-admin";
import {
  MERGE_COOKIE_MAX_AGE_SECONDS,
  readGuestId,
  signGuestId
} from "./merge-cookie";

export const MERGE_COOKIE = "pf_merge_from";

const COOKIE_PROBLEMS = {
  invalid:
    "The saved guest details could not be verified, so no work was moved.",
  expired:
    "This upgrade started more than a day ago, so the guest work was not moved."
};

function rememberGuest(cookieStore, guestId) {
  cookieStore.set(MERGE_COOKIE, signGuestId(guestId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MERGE_COOKIE_MAX_AGE_SECONDS
  });
}

function forgetGuest(cookieStore) {
  cookieStore.delete(MERGE_COOKIE);
}

async function getSignedInUser(supabase) {
  const {
    data: { user },
    error
  } = await supabase.auth.getUser();
  if (error) throw error;
  return user;
}

async function requireAccount() {
  const supabase = await createClient();
  const account = await getSignedInUser(supabase);
  if (!account || account.is_anonymous) {
    throw new Error("Sign in to an account before merging.");
  }
  return account;
}

async function findGuest(admin, guestId) {
  const {
    data: { user },
    error
  } = await admin.auth.admin.getUserById(guestId);
  if (error?.status === 404) return null;
  if (error) throw error;
  return user;
}

function canMerge(guest, account) {
  return guest.is_anonymous && guest.id !== account.id;
}

async function moveSessions(admin, fromUserId, toUserId) {
  const { data: moved, error } = await admin
    .from("sessions")
    .update({ user_id: toUserId })
    .eq("user_id", fromUserId)
    .select("id");
  if (error) throw error;
  return moved.length;
}

async function removeGuest(admin, guestId) {
  const { error } = await admin.auth.admin.deleteUser(guestId);
  if (error) throw error;
}

function notMerged() {
  return { merged: false, movedSessions: 0 };
}

export async function startGuestMerge() {
  const supabase = await createClient();
  const user = await getSignedInUser(supabase);
  if (!user?.is_anonymous) {
    throw new Error(
      "Only a guest can carry work into an account."
    );
  }

  const cookieStore = await cookies();
  rememberGuest(cookieStore, user.id);
}

export async function finishGuestMerge() {
  const cookieStore = await cookies();
  const saved = cookieStore.get(MERGE_COOKIE)?.value;
  if (!saved) return notMerged();

  const account = await requireAccount();

  const { guestId, error } = readGuestId(saved);
  if (error) {
    forgetGuest(cookieStore);
    throw new Error(COOKIE_PROBLEMS[error]);
  }

  const admin = createAdminClient();
  const guest = await findGuest(admin, guestId);
  if (!guest) {
    forgetGuest(cookieStore);
    throw new Error(
      "The guest no longer exists, so there was no work to move."
    );
  }
  if (!canMerge(guest, account)) {
    forgetGuest(cookieStore);
    return notMerged();
  }

  const movedSessions = await moveSessions(
    admin,
    guest.id,
    account.id
  );
  forgetGuest(cookieStore);
  await removeGuest(admin, guest.id);

  return { merged: true, movedSessions };
}
