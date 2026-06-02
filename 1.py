def is_palindrome(s):
    s = s.lower()
    s = s.replace(" ", "")
    return s == s[::-1]
