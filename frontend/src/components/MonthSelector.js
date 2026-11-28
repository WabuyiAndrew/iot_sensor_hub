import { Calendar, Clock, BarChart3 } from "lucide-react"

const QUICK_RANGES = [
  { value: "daily", label: "Daily", icon: Clock, description: "Today" },
  { value: "weekly", label: "Weekly", icon: Calendar, description: "Last 7 days" },
  { value: "monthly", label: "Monthly", icon: BarChart3, description: "This month" },
]

const MonthSelector = ({ onDateRangeChange, selectedRange, setSelectedRange }) => {
  const now = new Date()
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
  const selectedMonth = selectedRange.startsWith("month-") ? selectedRange.slice(6) : currentMonth
  const isSpecificMonth = selectedRange.startsWith("month-")
  const selectedLabel = isSpecificMonth
    ? new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : QUICK_RANGES.find((range) => range.value === selectedRange)?.description

  const selectQuickRange = (range) => {
    setSelectedRange(range.value)
    onDateRangeChange(null, null)
  }

  const selectMonth = (value) => {
    if (!value) return
    const [year, month] = value.split("-").map(Number)
    const startDate = new Date(year, month - 1, 1)
    const endDate = new Date(year, month, 0, 23, 59, 59, 999)
    setSelectedRange(`month-${value}`)
    onDateRangeChange(startDate, endDate)
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-2 mb-6">
      {QUICK_RANGES.map((range) => {
        const Icon = range.icon
        return (
          <button
            key={range.value}
            type="button"
            onClick={() => selectQuickRange(range)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg font-semibold transition-colors ${
              selectedRange === range.value
                ? "bg-blue-600 text-white shadow"
                : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-white hover:bg-gray-200 dark:hover:bg-gray-600"
            }`}
            title={range.description}
          >
            <Icon size={16} />
            <span className="text-sm">{range.label}</span>
          </button>
        )
      })}

      <label className={`flex items-center gap-2 px-4 py-2 rounded-lg font-semibold ${
        isSpecificMonth ? "bg-blue-600 text-white shadow" : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-white"
      }`}>
        <Calendar size={16} />
        <span className="text-sm">Choose month</span>
        <input
          aria-label="Choose month and year"
          type="month"
          value={selectedMonth}
          max={currentMonth}
          onChange={(event) => selectMonth(event.target.value)}
          className="min-w-[132px] bg-transparent text-sm outline-none"
        />
      </label>

      {selectedLabel && (
        <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 rounded-lg text-sm">
          <Calendar size={14} />
          <span>{selectedLabel}</span>
        </div>
      )}
    </div>
  )
}

export default MonthSelector
