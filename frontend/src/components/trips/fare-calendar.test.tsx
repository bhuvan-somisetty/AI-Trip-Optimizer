import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FareCalendar } from "@/components/trips/fare-calendar";
import * as api from "@/lib/api";

const days = ["2027-01-10", "2027-01-12", "2027-01-15"].map((date, i) => ({ date, price: 9000 + i * 500, airline: "6E", transfers: 0 }));

describe("FareCalendar", () => {
  it("round trip: the first tap is the departure, then it asks for the return on the way back's fares", async () => {
    const calls: string[] = [];
    vi.spyOn(api, "getFareCalendar").mockImplementation(async (_t, origin, destination, month) => {
      calls.push(`${origin}-${destination}`);
      return { origin, destination, month, days, cheapest: [days[0].date] };
    });
    const onPick = vi.fn();
    const onPickReturn = vi.fn();
    render(<FareCalendar token="t" origin="BLR" destination="DEL" value="2027-01-05" roundTrip returnValue={null} onPick={onPick} onPickReturn={onPickReturn} />);

    expect(await screen.findByText("Pick your departure date")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /2027-01-10/ }));
    expect(onPick).toHaveBeenCalledWith("2027-01-10");
    expect(await screen.findByText("Now pick your return date")).toBeInTheDocument();
    expect(calls).toContain("DEL-BLR");

    await userEvent.click(await screen.findByRole("button", { name: /2027-01-15/ }));
    expect(onPickReturn).toHaveBeenCalledWith("2027-01-15");
  });

  it("one way: a single tap sets the date", async () => {
    vi.spyOn(api, "getFareCalendar").mockResolvedValue({ origin: "BLR", destination: "DEL", month: "2027-01", days, cheapest: [] });
    const onPick = vi.fn();
    render(<FareCalendar token="t" origin="BLR" destination="DEL" value="2027-01-05" onPick={onPick} />);
    await userEvent.click(await screen.findByRole("button", { name: /2027-01-12/ }));
    expect(onPick).toHaveBeenCalledWith("2027-01-12");
    expect(screen.queryByText("Now pick your return date")).not.toBeInTheDocument();
  });
});
