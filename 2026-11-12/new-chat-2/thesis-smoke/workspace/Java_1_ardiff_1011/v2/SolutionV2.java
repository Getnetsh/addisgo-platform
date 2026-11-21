public class SolutionV2 {
    public static int snippet(int[] _localArr) {
        int sum = 0;
        for (int i = 0; i < _localArr.length; i++) {
            sum = sum + _localArr[i];
        }
        return sum;
    }
}