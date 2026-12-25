export async function api(path, b) {
  const res = await fetch(
    "/api/" + path,
    b
      ? {
          method: "POST",
          body: JSON.stringify(b),
          headers: { "Content-Type": "application/json" },
        }
      : { cache: "no-store" },
  );
  const result = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(result.error), { status: res.status });
  return result;
}
