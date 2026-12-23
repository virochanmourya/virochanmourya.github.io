// Made by portfolio_notes/tools/pipe/gen.py from a recording of the RTL (CoreAccel-V 308b040, Vivado xsim). Do not edit by hand.
// s: which instruction is in IF, ID, EX, MEM, WB (0 a nop before or after, -1 a bubble). w: wires in use. h: stages that hold. a: accumulator.
export interface Cycle { s: number[]; t: string; w?: string; h?: number[]; a?: number }
export interface Run { id: string; name: string; code: string[]; cycles: Cycle[] }
export const RUNS: Run[] = [
  {"id": "fwd", "name": "Forwarding", "code": ["addi t0, zero, 5", "addi t1, t0, 3", "add t2, t0, t1", "sw t2, 0(a0)"], "cycles": [
    {"s": [1, 0, 0, 0, 0], "t": "[1] is fetched from the instruction memory.", "w": "if"}, 
    {"s": [2, 1, 0, 0, 0], "t": "[1] is decoded, and [2] is fetched behind it.", "w": "if"}, 
    {"s": [3, 2, 1, 0, 0], "t": "[1] computes t0 = 5 in EX, while [2] in ID reads a t0 that is already out of date.", "w": "if"}, 
    {"s": [4, 3, 2, 1, 0], "t": "[2] needs t0 before it is in the registers, so EX takes it straight from [1] in MEM: 5 + 3 = 8.", "w": "ex if"}, 
    {"s": [0, 4, 3, 2, 1], "t": "[3] needs both results: t1 = 8 comes from [2] in MEM, t0 = 5 from [1] in WB, and the sum is 13.", "w": "ex mem wb"}, 
    {"s": [0, 0, 4, 3, 2], "t": "[4] gets t2 = 13 from [3] in the same way and writes it to the memory at the end of this cycle.", "w": "ex wb st"}, 
    {"s": [0, 0, 0, 4, 3], "t": "[3] writes t2 = 13 to the registers, and [4] passes MEM with nothing left to do.", "w": "wb"}, 
    {"s": [0, 0, 0, 0, 4], "t": "[4] is done: four instructions in 8 cycles, without a single stall."}]}, 
  {"id": "load", "name": "Load-use stall", "code": ["lw t0, 0(a0)", "addi t1, t0, 1", "add t2, t1, t0"], "cycles": [
    {"s": [1, 0, 0, 0, 0], "t": "[1], a load, is fetched.", "w": "if"}, 
    {"s": [2, 1, 0, 0, 0], "t": "[1] is decoded, and [2], which needs its result, is fetched.", "w": "if"}, 
    {"s": [3, 2, 1, 0, 0], "t": "[1] sends its address to the memory, but the data only comes in the next cycle, so [2] has to wait in ID.", "w": "if st", "h": [0, 1]}, 
    {"s": [3, 2, -1, 1, 0], "t": "The memory answers with 7. [2] and [3] have not moved, and an empty slot, a bubble, is in EX.", "w": "if ld"}, 
    {"s": [0, 3, 2, -1, 1], "t": "[2] enters EX one cycle late and gets the 7 from [1] in WB: 7 + 1 = 8.", "w": "mem wb"}, 
    {"s": [0, 0, 3, 2, -1], "t": "[3] gets t1 = 8 from [2] in MEM. It already read t0 = 7 in ID, just as [1] wrote it: the sum is 15.", "w": "ex"}, 
    {"s": [0, 0, 0, 3, 2], "t": "[2] writes t1 = 8 to the registers, and [3] passes through MEM.", "w": "wb"}, 
    {"s": [0, 0, 0, 0, 3], "t": "[3] writes t2 = 15: three instructions took 8 cycles, one more than without the stall.", "w": "wb"}]}, 
  {"id": "branch", "name": "Taken branch", "code": ["addi t0, zero, 3", "bne t0, zero, [5]", "addi t1, zero, 99", "addi t2, zero, 99", "addi t1, zero, 7"], "cycles": [
    {"s": [1, 0, 0, 0, 0], "t": "[1] is fetched.", "w": "if"}, 
    {"s": [2, 1, 0, 0, 0], "t": "[1] is decoded, and the branch [2] is fetched.", "w": "if"}, 
    {"s": [3, 2, 1, 0, 0], "t": "The branch is only decoded now, so the core simply fetches the next one, [3].", "w": "if"}, 
    {"s": [4, 3, 2, 1, 0], "t": "[2] gets t0 = 3 from [1] in MEM, sees that it is not 0 and sends the fetch to [5].", "w": "ex if"}, 
    {"s": [5, -1, -1, 2, 1], "t": "[3] and [4] were fetched too early: they are dropped, and [5] is fetched.", "w": "wb if"}, 
    {"s": [0, 5, -1, -1, 2], "t": "Two bubbles move on in their place, while [5] is decoded."}, 
    {"s": [0, 0, 5, -1, -1], "t": "[5] computes 7 in EX. The bubbles write nothing, so t1 and t2 never become 99."}, 
    {"s": [0, 0, 0, 5, -1], "t": "[5] passes through MEM."}, 
    {"s": [0, 0, 0, 0, 5], "t": "[5] writes t1 = 7: the taken branch cost two cycles.", "w": "wb"}]}, 
  {"id": "mac", "name": "MAC", "code": ["MAC_CLEAR", "MAC a0, a1", "MAC a2, a3", "MAC_RDLO t0"], "cycles": [
    {"s": [1, 0, 0, 0, 0], "t": "[1] is fetched.", "w": "if", "a": 0}, 
    {"s": [2, 1, 0, 0, 0], "t": "[1] is decoded, and [2], the first MAC, is fetched.", "w": "if", "a": 0}, 
    {"s": [3, 2, 1, 0, 0], "t": "[1] sets the accumulator to 0 at the end of this cycle.", "w": "if", "a": 0}, 
    {"s": [4, 3, 2, 1, 0], "t": "[2] starts: the MAC unit takes a0 = 5, and the address in a1 goes to port B of the memory.", "w": "if ma mb", "h": [0, 1, 2], "a": 0}, 
    {"s": [4, 3, 2, -1, 1], "t": "The memory answers with 3, and the unit multiplies 5 × 3. [3] and [4] wait.", "w": "if md", "h": [0, 1, 2], "a": 0}, 
    {"s": [4, 3, 2, -1, -1], "t": "The product, 15, is added to the low half of the accumulator.", "w": "if", "h": [0, 1, 2], "a": 0}, 
    {"s": [4, 3, 2, -1, -1], "t": "The high half follows with the carry, and overflow is checked.", "w": "if", "h": [0, 1, 2], "a": 0}, 
    {"s": [4, 3, 2, -1, -1], "t": "The accumulator holds 15, so [2] may leave EX.", "w": "if", "a": 15}, 
    {"s": [0, 4, 3, 2, -1], "t": "[3] enters EX right behind it and starts with a2 = 4 and the next address.", "w": "ma mb", "h": [1, 2], "a": 15}, 
    {"s": [0, 4, 3, -1, 2], "t": "The memory answers with 6: 4 × 6.", "w": "md", "h": [1, 2], "a": 15}, 
    {"s": [0, 4, 3, -1, -1], "t": "The product, 24, is added to the low half.", "h": [1, 2], "a": 15}, 
    {"s": [0, 4, 3, -1, -1], "t": "Then the high half.", "h": [1, 2], "a": 15}, 
    {"s": [0, 4, 3, -1, -1], "t": "15 + 24 = 39: the second MAC is done.", "a": 39}, 
    {"s": [0, 0, 4, 3, -1], "t": "[4] reads the low 32 bits of the accumulator in EX: 39.", "w": "mr", "a": 39}, 
    {"s": [0, 0, 0, 4, 3], "t": "[4] passes through MEM.", "a": 39}, 
    {"s": [0, 0, 0, 0, 4], "t": "[4] writes t0 = 39. Each MAC was in EX for five cycles, and nothing was lost behind it.", "w": "wb", "a": 39}]}];
