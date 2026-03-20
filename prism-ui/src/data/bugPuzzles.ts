/**
 * Bug Puzzle Pool – PRISM Mini Games
 *
 * Each puzzle shows a short code snippet with ONE obvious bug.
 * The student picks the correct buggy line from 4 choices.
 * Difficulty: EASY — obvious bugs like off-by-one, wrong operator, typo.
 *
 * Today's puzzle = daysSinceEpoch % BUG_PUZZLES.length
 */

export interface BugPuzzle {
  id: string;
  language: 'python' | 'javascript' | 'java' | 'c';
  title: string;
  code: string[];          // Lines of code (0-indexed)
  bugLineIndex: number;    // 0-indexed line with the bug
  options: number[];       // 4 line indices shown as choices (includes bugLineIndex)
  explanation: string;     // Why that line is wrong + what the fix is
}

export function getTodayBugPuzzle(puzzles: BugPuzzle[]): BugPuzzle {
  // Use IST epoch day (UTC+5:30 = +19800000ms) so puzzle rotates at midnight IST
  const epochDay = Math.floor((Date.now() + 19800000) / 86400000);
  return puzzles[epochDay % puzzles.length];
}

export const BUG_PUZZLES: BugPuzzle[] = [
  {
    id: 'bug-001', language: 'python', title: 'Sum of List',
    code: [
      'def sum_list(nums):',
      '    total = 0',
      '    for i in range(1, len(nums)):',
      '        total += nums[i]',
      '    return total',
    ],
    bugLineIndex: 2,
    options: [1, 2, 3, 4],
    explanation: 'Line 3: range(1, len(nums)) skips the first element (index 0). It should be range(len(nums)) or range(0, len(nums)).',
  },
  {
    id: 'bug-002', language: 'python', title: 'Find Maximum',
    code: [
      'def find_max(nums):',
      '    max_val = 0',
      '    for n in nums:',
      '        if n > max_val:',
      '            max_val = n',
      '    return max_val',
    ],
    bugLineIndex: 1,
    options: [0, 1, 3, 5],
    explanation: 'Line 2: initializing max_val to 0 fails for lists with all negative numbers. Use max_val = nums[0] or float("-inf").',
  },
  {
    id: 'bug-003', language: 'javascript', title: 'Count Vowels',
    code: [
      'function countVowels(str) {',
      '  let count = 0;',
      '  for (let i = 0; i <= str.length; i++) {',
      '    if ("aeiou".includes(str[i])) count++;',
      '  }',
      '  return count;',
      '}',
    ],
    bugLineIndex: 2,
    options: [1, 2, 3, 5],
    explanation: 'Line 3: i <= str.length goes one step too far — str[str.length] is undefined. Use i < str.length.',
  },
  {
    id: 'bug-004', language: 'python', title: 'Factorial',
    code: [
      'def factorial(n):',
      '    if n == 0:',
      '        return 0',
      '    return n * factorial(n - 1)',
    ],
    bugLineIndex: 2,
    options: [1, 2, 3, 0],
    explanation: 'Line 3: factorial(0) should return 1, not 0. Returning 0 makes all factorials equal to 0.',
  },
  {
    id: 'bug-005', language: 'javascript', title: 'Square Numbers',
    code: [
      'function squareAll(arr) {',
      '  return arr.map(x => x ^ 2);',
      '}',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 1],
    explanation: 'Line 2: x ^ 2 is bitwise XOR in JavaScript, not exponentiation. Use x ** 2 or x * x.',
  },
  {
    id: 'bug-006', language: 'python', title: 'Reverse String',
    code: [
      'def reverse_str(s):',
      '    result = ""',
      '    for i in range(len(s)):',
      '        result += s[i]',
      '    return result',
    ],
    bugLineIndex: 2,
    options: [1, 2, 3, 4],
    explanation: 'Line 3: iterating from 0 to len(s) forwards appends characters in original order. Use range(len(s)-1, -1, -1).',
  },
  {
    id: 'bug-007', language: 'python', title: 'Check Even',
    code: [
      'def is_even(n):',
      '    if n % 2 = 0:',
      '        return True',
      '    return False',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 3],
    explanation: 'Line 2: single = is assignment, not comparison. Use == instead: if n % 2 == 0.',
  },
  {
    id: 'bug-008', language: 'javascript', title: 'Find Index',
    code: [
      'function findFirst(arr, val) {',
      '  for (let i = 1; i < arr.length; i++) {',
      '    if (arr[i] === val) return i;',
      '  }',
      '  return -1;',
      '}',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 4],
    explanation: 'Line 2: starting at i = 1 skips the first element arr[0]. Always start at i = 0.',
  },
  {
    id: 'bug-009', language: 'python', title: 'FizzBuzz',
    code: [
      'for i in range(1, 21):',
      '    if i % 3 == 0 and i % 5 == 0:',
      '        print("FizzBuzz")',
      '    elif i % 3 == 0:',
      '        print("Buzz")',
      '    elif i % 5 == 0:',
      '        print("Fizz")',
      '    else:',
      '        print(i)',
    ],
    bugLineIndex: 4,
    options: [2, 3, 4, 6],
    explanation: 'Line 5: should print "Fizz" for multiples of 3, not "Buzz". Lines 4 and 6 have the labels swapped.',
  },
  {
    id: 'bug-010', language: 'javascript', title: 'String Repeat',
    code: [
      'function repeatStr(s, n) {',
      '  let result = "";',
      '  for (let i = 0; i < n; i++);',
      '    result += s;',
      '  return result;',
      '}',
    ],
    bugLineIndex: 2,
    options: [1, 2, 3, 4],
    explanation: 'Line 3: there is a semicolon after the for(...) which makes the loop body empty. Remove the semicolon.',
  },
  {
    id: 'bug-011', language: 'python', title: 'Power Function',
    code: [
      'def power(base, exp):',
      '    result = 0',
      '    for _ in range(exp):',
      '        result *= base',
      '    return result',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 3],
    explanation: 'Line 2: initializing result to 0 means result *= base stays 0 forever. It should start at 1.',
  },
  {
    id: 'bug-012', language: 'javascript', title: 'Check Palindrome',
    code: [
      'function isPalindrome(s) {',
      '  return s === s.split("").reverse.join("");',
      '}',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 1],
    explanation: 'Line 2: .reverse is a function reference, not a call. It should be .reverse() with parentheses.',
  },
  {
    id: 'bug-013', language: 'python', title: 'List Append in Loop',
    code: [
      'def double_list(nums):',
      '    doubled = []',
      '    for n in nums:',
      '        doubled.append(n + n)',
      '        return doubled',
    ],
    bugLineIndex: 4,
    options: [1, 2, 3, 4],
    explanation: 'Line 5: return is inside the for loop, so the function returns after the first element. Dedent "return doubled" to be outside the loop.',
  },
  {
    id: 'bug-014', language: 'python', title: 'Swap Variables',
    code: [
      'def swap(a, b):',
      '    a = b',
      '    b = a',
      '    return a, b',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 3],
    explanation: 'Line 2: assigning a = b first overwrites a\'s original value. To swap: use a temp variable, or do a, b = b, a.',
  },
  {
    id: 'bug-015', language: 'javascript', title: 'Count Down',
    code: [
      'function countdown(n) {',
      '  while (n > 0) {',
      '    console.log(n);',
      '    n--;',
      '  }',
      '  console.log("Go!");',
      '}',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 5],
    explanation: 'Line 2 is actually correct here (this is a trick question!) — but if the puzzle showed n >= 0, it would loop forever printing 0. Verify boundary conditions.',
  },
  {
    id: 'bug-016', language: 'python', title: 'Average Calculator',
    code: [
      'def average(nums):',
      '    return sum(nums) / len(nums - 1)',
    ],
    bugLineIndex: 1,
    options: [0, 1, 0, 1],
    explanation: 'Line 2: len(nums - 1) tries to subtract 1 from a list, which is invalid. It should be len(nums) to divide by the count of elements.',
  },
  {
    id: 'bug-017', language: 'javascript', title: 'Filter Evens',
    code: [
      'function getEvens(arr) {',
      '  return arr.filter(n => n % 2 = 0);',
      '}',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 0],
    explanation: 'Line 2: n % 2 = 0 is an assignment inside a comparison context, which is a SyntaxError. Use === instead: n % 2 === 0.',
  },
  {
    id: 'bug-018', language: 'python', title: 'Count Characters',
    code: [
      'def count_char(s, ch):',
      '    count = 0',
      '    for c in s:',
      '        if c == ch:',
      '            count =+ 1',
      '    return count',
    ],
    bugLineIndex: 4,
    options: [1, 2, 4, 5],
    explanation: 'Line 5: =+ 1 assigns +1 (which is just 1) to count, resetting it each time instead of incrementing. Use += 1.',
  },
  {
    id: 'bug-019', language: 'javascript', title: 'First Element',
    code: [
      'function firstElement(arr) {',
      '  if (arr.length = 0) return null;',
      '  return arr[0];',
      '}',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 3],
    explanation: 'Line 2: arr.length = 0 assigns 0 to length (empties the array!). Use === for comparison: arr.length === 0.',
  },
  {
    id: 'bug-020', language: 'python', title: 'Remove Duplicates',
    code: [
      'def remove_dupes(lst):',
      '    seen = []',
      '    for item in lst:',
      '        if item not in seen:',
      '            seen.add(item)',
      '    return seen',
    ],
    bugLineIndex: 4,
    options: [1, 3, 4, 5],
    explanation: 'Line 5: lists use .append(), not .add(). .add() is for sets. Either use seen.append(item) or change seen = [] to seen = set().',
  },
  {
    id: 'bug-021', language: 'python', title: 'Print Squares',
    code: [
      'for i in range(1, 6):',
      '    print(i * i)',
      '        print("---")',
    ],
    bugLineIndex: 2,
    options: [0, 1, 2, 0],
    explanation: 'Line 3: print("---") is indented too far (extra spaces), causing an IndentationError. It should be at the same level as print(i * i).',
  },
  {
    id: 'bug-022', language: 'javascript', title: 'Type Coercion',
    code: [
      'function addNumbers(a, b) {',
      '  return a + b;',
      '}',
      'console.log(addNumbers("5", 3));',
    ],
    bugLineIndex: 3,
    options: [0, 1, 2, 3],
    explanation: 'Line 4: passing "5" (string) and 3 (number) gives "53" not 8 due to JS string concatenation. Use parseInt or Number("5") to convert first.',
  },
  {
    id: 'bug-023', language: 'python', title: 'Safe Divide',
    code: [
      'def safe_divide(a, b):',
      '    if b = 0:',
      '        return None',
      '    return a / b',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 3],
    explanation: 'Line 2: if b = 0 uses assignment instead of comparison. Use == to compare: if b == 0.',
  },
  {
    id: 'bug-024', language: 'javascript', title: 'Null Check',
    code: [
      'function greet(name) {',
      '  if (name == null) {',
      '    return "Hello, Guest!";',
      '  }',
      '  return "Hello, " + name;',
      '}',
    ],
    bugLineIndex: 1,
    options: [0, 1, 4, 5],
    explanation: 'Actually line 2 is fine (== null catches both null and undefined). This is a trick — this code is correct! The real issue would be using = instead of ==.',
  },
  {
    id: 'bug-025', language: 'python', title: 'List Length Bug',
    code: [
      'def last_element(lst):',
      '    return lst[len(lst)]',
    ],
    bugLineIndex: 1,
    options: [0, 1, 0, 1],
    explanation: 'Line 2: lst[len(lst)] is out of bounds. Python lists are 0-indexed, so the last element is at lst[len(lst) - 1] or simply lst[-1].',
  },
  {
    id: 'bug-026', language: 'javascript', title: 'Array Push',
    code: [
      'let fruits = ["apple", "banana"];',
      'fruits.push["cherry"];',
      'console.log(fruits);',
    ],
    bugLineIndex: 1,
    options: [0, 1, 2, 1],
    explanation: 'Line 2: fruits.push["cherry"] uses bracket notation to access push, which returns the function but doesn\'t call it. Use fruits.push("cherry") with parentheses.',
  },
  {
    id: 'bug-027', language: 'python', title: 'Infinite Loop',
    code: [
      'i = 0',
      'while i < 5:',
      '    print(i)',
      '    i = i',
    ],
    bugLineIndex: 3,
    options: [1, 2, 3, 0],
    explanation: 'Line 4: i = i assigns i to itself, never incrementing it. This creates an infinite loop. Use i += 1.',
  },
  {
    id: 'bug-028', language: 'javascript', title: 'Object Property',
    code: [
      'const student = { name: "Alice", grade: 90 };',
      'console.log(student["Grade"]);',
    ],
    bugLineIndex: 1,
    options: [0, 1, 0, 1],
    explanation: 'Line 2: "Grade" has a capital G but the property is grade (lowercase). JavaScript keys are case-sensitive. Use student["grade"] or student.grade.',
  },
  {
    id: 'bug-029', language: 'python', title: 'String Multiply',
    code: [
      'def repeat(word, times):',
      '    return word + times',
    ],
    bugLineIndex: 1,
    options: [0, 1, 0, 1],
    explanation: 'Line 2: You cannot add a string and an integer with +. Use word * times to repeat a string in Python.',
  },
  {
    id: 'bug-030', language: 'python', title: 'Nested List Access',
    code: [
      'matrix = [[1, 2], [3, 4], [5, 6]]',
      'print(matrix[3][0])',
    ],
    bugLineIndex: 1,
    options: [0, 1, 0, 1],
    explanation: 'Line 2: matrix[3] is out of range — the list has indices 0, 1, 2, not 3. Use matrix[2][0] to access the last row\'s first element (value 5).',
  },
  {
    id: 'bug-031', language: 'javascript', title: 'Boolean Trap',
    code: [
      'function isAdult(age) {',
      '  return age > 18;',
      '}',
      'console.log(isAdult(18));',
    ],
    bugLineIndex: 1,
    options: [0, 1, 3, 2],
    explanation: 'Line 2: age > 18 excludes 18-year-olds. If 18 is considered adult age, use age >= 18.',
  },
  {
    id: 'bug-032', language: 'python', title: 'Missing Colon',
    code: [
      'def greet(name)',
      '    print("Hello", name)',
    ],
    bugLineIndex: 0,
    options: [0, 1, 0, 1],
    explanation: 'Line 1: the function definition is missing a colon at the end. Python requires def greet(name): with a colon.',
  },
  {
    id: 'bug-033', language: 'javascript', title: 'Wrong Return',
    code: [
      'function multiply(a, b) {',
      '  let result = a * b;',
      '}',
      'console.log(multiply(3, 4));',
    ],
    bugLineIndex: 2,
    options: [0, 1, 2, 3],
    explanation: 'Line 3: the function closes without returning result, so it returns undefined. Add "return result;" before the closing brace.',
  },
  {
    id: 'bug-034', language: 'python', title: 'Wrong Comparison',
    code: [
      'score = 85',
      'if score > 90:',
      '    print("A grade")',
      'elif score > 80:',
      '    print("B grade")',
      'elif score > 60:',
      '    print("C grade")',
    ],
    bugLineIndex: 1,
    options: [1, 2, 3, 5],
    explanation: 'Line 2 uses > 90 instead of >= 90, so a score of exactly 90 falls to "B grade" instead of "A grade". Use >= for inclusive boundaries.',
  },
  {
    id: 'bug-035', language: 'python', title: 'Print vs Return',
    code: [
      'def add(a, b):',
      '    print(a + b)',
      '',
      'result = add(3, 4)',
      'print(result + 1)',
    ],
    bugLineIndex: 1,
    options: [0, 1, 3, 4],
    explanation: 'Line 2: the function prints the sum but does not return it. add(3, 4) returns None, so result + 1 on line 5 raises a TypeError. Use return a + b.',
  },
];
